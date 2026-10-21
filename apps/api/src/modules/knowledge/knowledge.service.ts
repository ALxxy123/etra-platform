import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  KnowledgeCategory,
  KnowledgeRevision,
  KnowledgeSourceKind,
} from '@prisma/client';
import {
  KNOWLEDGE_KEY_PATTERN,
  KNOWLEDGE_LOCALES,
  MAX_BODY_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_VERIFICATION_AGE_DAYS,
  contentHash,
  detectContentFlags,
  normalizeText,
  sensitivityOf,
  toPlainText,
} from './knowledge-content';
import {
  KNOWLEDGE_REPOSITORY,
  type AuditEventInput,
  type EntryWithPublished,
  type IKnowledgeRepository,
} from './knowledge.repository';

export interface Actor {
  /** User id, or null when the system itself (extractor / synchronizer) acts. */
  id: string | null;
}

export interface DraftInput {
  key: string;
  locale: string;
  category: KnowledgeCategory;
  title: string;
  body: string;
  sourceUrl?: string | null;
  sourceRef?: string | null;
}

export type IngestOutcome =
  | { outcome: 'created'; entryId: string; revisionId: string }
  | { outcome: 'changed'; entryId: string; revisionId: string }
  | { outcome: 'unchanged'; entryId: string; revisionId: string };

/**
 * What the assistant is allowed to know about a topic. Anything but `ok` means: do not answer from
 * the knowledge base, use the safe fallback (point to ETRA support) instead.
 */
export type Answerable =
  | {
      status: 'ok';
      key: string;
      locale: string;
      category: KnowledgeCategory;
      title: string;
      body: string;
      version: number;
      sourceUrl: string | null;
      sourceKind: KnowledgeSourceKind;
      approvedAt: Date | null;
      lastVerifiedAt: Date;
      /** The live source has changed since approval; the approved text is still the last reviewed one. */
      pendingChange: boolean;
      contentFlags: string[];
    }
  | { status: 'missing'; availableLocales: string[] }
  | { status: 'stale'; lastVerifiedAt: Date }
  /** Published text that no human or live fetch has ever verified: treated like missing. */
  | { status: 'unverified' }
  | { status: 'contradictory' };

const DAY_MS = 86_400_000;

@Injectable()
export class KnowledgeService {
  constructor(@Inject(KNOWLEDGE_REPOSITORY) private readonly repo: IKnowledgeRepository) {}

  // ───────── drafts ─────────

  /** A person writes or pastes a draft. It starts in DRAFT and is invisible to the assistant. */
  async createDraft(input: DraftInput, actor: Actor, now = new Date()) {
    const result = await this.ingest(input, 'MANUAL', actor, now);
    return result;
  }

  /**
   * Shared by manual drafts, repository extraction and website synchronization. Never publishes.
   * Same text as the newest revision → just re-verifies it; different text → a new DRAFT, and the
   * entry is marked as diverged when something is already published.
   */
  async ingest(
    input: DraftInput,
    sourceKind: KnowledgeSourceKind,
    actor: Actor,
    now = new Date(),
  ): Promise<IngestOutcome> {
    const clean = this.validate(input);
    const hash = contentHash(clean.title, clean.body);
    const flags: string[] = detectContentFlags(clean.title, clean.body);
    if (flags.includes('secret_like')) {
      throw new BadRequestException('secret_like_content_refused');
    }
    // Text read from the repository sources is NOT compared with the deployed website by this process. It
    // is labelled as such, and a reviewer must name that flag and confirm it against the public page.
    if (sourceKind === 'REPOSITORY_EXTRACT') flags.push('live_source_unverified');
    // Only a human (MANUAL) or a live fetch (PUBLIC_SITE_SYNC) counts as verifying the text; re-running the
    // repository extractor never does.
    const verifies = sourceKind !== 'REPOSITORY_EXTRACT';

    const existing = await this.repo.findEntryByKey(clean.key, clean.locale);
    if (existing) {
      const latest = await this.repo.latestRevision(existing.id);
      // The source went back to exactly the approved wording: the contradiction is over, and any pending
      // DRAFTs that captured the temporary text are obsolete. Revisions already IN_REVIEW or APPROVED stay.
      const published = existing.publishedRevision;
      if (published && published.contentHash === hash && latest && latest.id !== published.id) {
        if (verifies) await this.repo.markVerified(published.id, now);
        const obsolete = await this.repo.supersedeOlderDrafts(existing.id, published.id);
        if (existing.divergedAt) await this.repo.setDiverged(existing.id, null);
        if (verifies || obsolete.length > 0) {
          await this.audit({
            action: 'SOURCE_VERIFIED',
            entryId: existing.id,
            revisionId: published.id,
            actorId: actor.id,
            detail: { sourceKind, contentHash: hash, reverted: true, verified: verifies, supersededDrafts: obsolete },
          });
        }
        return { outcome: 'unchanged', entryId: existing.id, revisionId: published.id };
      }
      if (latest && latest.contentHash === hash) {
        if (verifies) await this.repo.markVerified(latest.id, now);
        if (existing.publishedRevision?.contentHash === hash) {
          if (existing.divergedAt) await this.repo.setDiverged(existing.id, null);
          if (verifies && existing.publishedRevisionId !== latest.id) {
            await this.repo.markVerified(existing.publishedRevisionId as string, now);
          }
        }
        if (verifies) {
          await this.audit({
            action: 'SOURCE_VERIFIED',
            entryId: existing.id,
            revisionId: latest.id,
            actorId: actor.id,
            detail: { sourceKind, contentHash: hash },
          });
        }
        return { outcome: 'unchanged', entryId: existing.id, revisionId: latest.id };
      }
    }

    const { entry, revision, entryCreated } = await this.repo.createRevision(
      {
        key: clean.key,
        locale: clean.locale,
        category: clean.category,
        sensitivity: sensitivityOf(clean.category),
      },
      {
        title: clean.title,
        body: clean.body,
        sourceKind,
        sourceUrl: clean.sourceUrl,
        sourceRef: clean.sourceRef,
        contentHash: hash,
        // The person who brought the text in is its author for maker-checker purposes, whether they typed it
        // or ran the import/sync. Only a fully unattended run (no actor) leaves the author empty.
        authorId: actor.id,
        // Extracted text has NO verification time (null) until a reviewer confirms it against the public page.
        lastVerifiedAt: verifies ? now : null,
        contentFlags: flags,
      },
    );

    // A newer text replaces older DRAFTs only (they carry no review work). A revision that is IN_REVIEW or
    // APPROVED is never discarded by an import or a sync; it stays exactly as the reviewer left it until a
    // person explicitly rejects it, and the audit event below names every draft that was replaced.
    const supersededDrafts = entryCreated ? [] : await this.repo.supersedeOlderDrafts(entry.id, revision.id);
    if (!entryCreated && entry.publishedRevisionId && sourceKind !== 'MANUAL') {
      await this.repo.setDiverged(entry.id, now);
    }
    await this.audit({
      action: entryCreated || sourceKind === 'MANUAL' ? 'DRAFT_CREATED' : 'SOURCE_CHANGED',
      entryId: entry.id,
      revisionId: revision.id,
      actorId: actor.id,
      detail: { sourceKind, version: revision.version, contentHash: hash, flags, supersededDrafts },
    });
    return {
      outcome: entryCreated ? 'created' : 'changed',
      entryId: entry.id,
      revisionId: revision.id,
    };
  }

  // ───────── review workflow ─────────

  async submit(revisionId: string, actor: Actor) {
    const revision = await this.requireRevision(revisionId);
    const moved = await this.repo.transitionRevision(revisionId, ['DRAFT'], 'IN_REVIEW');
    if (!moved) throw new ConflictException(`revision_not_submittable:${revision.status}`);
    await this.audit({
      action: 'SUBMITTED',
      entryId: revision.entryId,
      revisionId,
      actorId: actor.id,
      detail: { flags: revision.contentFlags },
    });
    return moved;
  }

  /**
   * Maker-checker. The approver must not be the author, must acknowledge every content flag by name,
   * and must confirm the text against its public source for source-derived or financial/legal text.
   */
  async approve(
    revisionId: string,
    actor: Actor & { id: string },
    input: { acknowledgedFlags: string[]; confirmedAgainstSource: boolean },
    now = new Date(),
  ) {
    const revision = await this.requireRevision(revisionId);
    const entry = await this.requireEntry(revision.entryId);
    if (revision.authorId && revision.authorId === actor.id) {
      throw new ForbiddenException('approver_must_differ_from_author');
    }
    const missing = revision.contentFlags.filter((flag) => !input.acknowledgedFlags.includes(flag));
    if (missing.length > 0) {
      throw new ConflictException({ code: 'unacknowledged_flags', flags: missing });
    }
    const needsSourceConfirmation =
      entry.sensitivity === 'FINANCIAL_LEGAL' || revision.sourceUrl !== null;
    if (needsSourceConfirmation && !input.confirmedAgainstSource) {
      throw new ConflictException('source_confirmation_required');
    }
    const moved = await this.repo.transitionRevision(revisionId, ['IN_REVIEW'], 'APPROVED', {
      approvedById: actor.id,
      approvedAt: now,
      acknowledgedFlags: input.acknowledgedFlags,
    });
    if (!moved) throw new ConflictException(`revision_not_approvable:${revision.status}`);
    // The reviewer compared the text with the public page: that comparison is the verification, and it is
    // recorded under their name and time (never inferred from extraction).
    if (input.confirmedAgainstSource) await this.repo.markVerified(revisionId, now);
    await this.audit({
      action: 'APPROVED',
      entryId: revision.entryId,
      revisionId,
      actorId: actor.id,
      detail: { acknowledgedFlags: input.acknowledgedFlags, confirmedAgainstSource: input.confirmedAgainstSource },
    });
    return input.confirmedAgainstSource ? { ...moved, lastVerifiedAt: now } : moved;
  }

  async reject(revisionId: string, actor: Actor, reason: string) {
    const revision = await this.requireRevision(revisionId);
    const moved = await this.repo.transitionRevision(
      revisionId,
      ['DRAFT', 'IN_REVIEW', 'APPROVED'],
      'REJECTED',
    );
    if (!moved) throw new ConflictException(`revision_not_rejectable:${revision.status}`);
    await this.audit({
      action: 'REJECTED',
      entryId: revision.entryId,
      revisionId,
      actorId: actor.id,
      detail: { reason: toPlainText(reason).slice(0, 500) },
    });
    return moved;
  }

  async publish(revisionId: string, actor: Actor, now = new Date()) {
    const revision = await this.requireRevision(revisionId);
    const entry = await this.requireEntry(revision.entryId);
    if (revision.status !== 'APPROVED') {
      throw new ConflictException(`revision_not_publishable:${revision.status}`);
    }
    // Fail closed: a revision nobody has verified (null) cannot be published, and neither can one whose
    // verification has expired.
    if (revision.lastVerifiedAt === null) {
      throw new ConflictException('source_verification_required');
    }
    if (this.isStale(entry.sensitivity, revision.lastVerifiedAt, now)) {
      throw new ConflictException('source_verification_expired');
    }
    const published = await this.repo.publish(entry.id, revision.id, now);
    if (!published) throw new ConflictException('revision_not_publishable:changed');
    // Publication names an exact revision, which may be older than the newest one (approved work is never
    // discarded). If a newer SOURCE-derived text exists, the published text no longer matches the source,
    // so the entry is marked as diverged and financial/legal text stays unanswerable until that newer text
    // is reviewed. If the published revision IS the newest, nothing contradicts it.
    const latest = await this.repo.latestRevision(entry.id);
    if (latest?.id === published.id) await this.repo.setDiverged(entry.id, null);
    else if (latest && latest.sourceKind !== 'MANUAL') await this.repo.setDiverged(entry.id, now);
    await this.audit({
      action: 'PUBLISHED',
      entryId: entry.id,
      revisionId,
      actorId: actor.id,
      detail: { version: published.version, newerRevisionExists: latest?.id !== published.id },
    });
    return published;
  }

  /** Withdraws the published text: the assistant immediately stops using it. */
  async archive(entryId: string, actor: Actor, now = new Date()) {
    await this.requireEntry(entryId);
    const archived = await this.repo.unpublish(entryId, now);
    if (!archived) throw new ConflictException('nothing_published');
    await this.audit({
      action: 'ARCHIVED',
      entryId,
      revisionId: archived.id,
      actorId: actor.id,
      detail: { version: archived.version },
    });
    return archived;
  }

  /** A person re-checked the published text against the live page: resets the staleness clock. */
  async verifyPublished(entryId: string, actor: Actor, now = new Date()) {
    const entry = await this.requireEntry(entryId);
    if (!entry.publishedRevisionId) throw new ConflictException('nothing_published');
    await this.repo.markVerified(entry.publishedRevisionId, now);
    await this.audit({
      action: 'SOURCE_VERIFIED',
      entryId,
      revisionId: entry.publishedRevisionId,
      actorId: actor.id,
      detail: { by: 'human' },
    });
  }

  // ───────── retrieval for the assistant ─────────

  /**
   * The single read path the assistant may use. Returns text only when it is published, recently
   * verified and (for financial/legal text) not contradicted by a newer public source.
   */
  async getAnswerable(key: string, locale: string, now = new Date()): Promise<Answerable> {
    const entry = await this.repo.findEntryByKey(key, locale);
    const published = entry?.publishedRevision;
    if (!entry || !published) {
      return { status: 'missing', availableLocales: (await this.repo.publishedLocalesOf(key)).filter((l) => l !== locale) };
    }
    if (entry.sensitivity === 'FINANCIAL_LEGAL' && entry.divergedAt) {
      return { status: 'contradictory' };
    }
    // Fail closed: never-verified published text (null) is not answerable, exactly like missing text.
    if (published.lastVerifiedAt === null) return { status: 'unverified' };
    if (this.isStale(entry.sensitivity, published.lastVerifiedAt, now)) {
      return { status: 'stale', lastVerifiedAt: published.lastVerifiedAt };
    }
    return {
      status: 'ok',
      key: entry.key,
      locale: entry.locale,
      category: entry.category,
      title: published.title,
      body: published.body,
      version: published.version,
      sourceUrl: published.sourceUrl,
      sourceKind: published.sourceKind,
      approvedAt: published.approvedAt,
      lastVerifiedAt: published.lastVerifiedAt,
      pendingChange: entry.divergedAt !== null,
      contentFlags: published.contentFlags,
    };
  }

  // ───────── reads for the admin screens ─────────

  listEntries(filter: { locale?: string; category?: KnowledgeCategory; published?: boolean }) {
    return this.repo.listEntries(filter);
  }

  async getEntry(id: string) {
    const entry = await this.requireEntry(id);
    return { entry, revisions: await this.repo.listRevisions(id) };
  }

  listAudit(entryId: string | undefined, limit = 100) {
    return this.repo.listAudit({ entryId, limit });
  }

  /** Records an event that is not tied to a state change (e.g. a skipped synchronization). */
  recordEvent(event: AuditEventInput) {
    return this.audit(event);
  }

  // ───────── helpers ─────────

  private isStale(sensitivity: 'PUBLIC_INFO' | 'FINANCIAL_LEGAL', verifiedAt: Date | null, now: Date) {
    if (verifiedAt === null) return true;
    return now.getTime() - verifiedAt.getTime() > MAX_VERIFICATION_AGE_DAYS[sensitivity] * DAY_MS;
  }

  private validate(input: DraftInput) {
    if (!KNOWLEDGE_KEY_PATTERN.test(input.key)) throw new BadRequestException('invalid_key');
    if (!(KNOWLEDGE_LOCALES as readonly string[]).includes(input.locale)) {
      throw new BadRequestException('invalid_locale');
    }
    const title = toPlainText(input.title);
    const body = toPlainText(input.body);
    if (!title || title.length > MAX_TITLE_LENGTH) throw new BadRequestException('invalid_title');
    if (!body || body.length > MAX_BODY_LENGTH) throw new BadRequestException('invalid_body');
    return {
      key: input.key,
      locale: input.locale,
      category: input.category,
      title: normalizeText(title),
      body: normalizeText(body),
      sourceUrl: input.sourceUrl ?? null,
      sourceRef: input.sourceRef ? input.sourceRef.slice(0, 200) : null,
    };
  }

  private async requireRevision(id: string): Promise<KnowledgeRevision> {
    const revision = await this.repo.getRevision(id);
    if (!revision) throw new NotFoundException('revision_not_found');
    return revision;
  }

  private async requireEntry(id: string): Promise<EntryWithPublished> {
    const entry = await this.repo.findEntryById(id);
    if (!entry) throw new NotFoundException('entry_not_found');
    return entry;
  }

  private audit(event: AuditEventInput) {
    return this.repo.appendAudit(event);
  }
}
