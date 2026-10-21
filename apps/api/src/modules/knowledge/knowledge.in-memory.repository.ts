import { randomUUID } from 'node:crypto';
import type {
  KnowledgeAuditEvent,
  KnowledgeEntry,
  KnowledgeRevision,
  KnowledgeRevisionStatus,
  Prisma,
} from '@prisma/client';
import type {
  AuditEventInput,
  EntryIdentity,
  EntryListFilter,
  EntryWithPublished,
  IKnowledgeRepository,
  NewRevisionData,
} from './knowledge.repository';

/**
 * In-memory implementation of the storage contract, for unit tests only. It mirrors the guarantees of
 * the PostgreSQL implementation that tests depend on: `(key, locale)` uniqueness, per-entry version
 * numbering, compare-and-set transitions, single published revision per entry, append-only audit.
 */
export class InMemoryKnowledgeRepository implements IKnowledgeRepository {
  readonly entries = new Map<string, KnowledgeEntry>();
  readonly revisions = new Map<string, KnowledgeRevision>();
  readonly audit: KnowledgeAuditEvent[] = [];
  private clock = 0;

  private tick(): Date {
    return new Date(Date.UTC(2026, 9, 21, 0, 0, this.clock++));
  }

  private withPublished(entry: KnowledgeEntry): EntryWithPublished {
    return {
      ...entry,
      publishedRevision: entry.publishedRevisionId
        ? (this.revisions.get(entry.publishedRevisionId) ?? null)
        : null,
    };
  }

  private byKey(key: string, locale: string): KnowledgeEntry | undefined {
    return [...this.entries.values()].find((e) => e.key === key && e.locale === locale);
  }

  async findEntryByKey(key: string, locale: string) {
    const entry = this.byKey(key, locale);
    return entry ? this.withPublished(entry) : null;
  }

  async findEntryById(id: string) {
    const entry = this.entries.get(id);
    return entry ? this.withPublished(entry) : null;
  }

  async publishedLocalesOf(key: string) {
    return [...this.entries.values()]
      .filter((e) => e.key === key && e.publishedRevisionId !== null)
      .map((e) => e.locale)
      .sort();
  }

  async listEntries(filter: EntryListFilter) {
    return [...this.entries.values()]
      .filter((e) => (filter.locale ? e.locale === filter.locale : true))
      .filter((e) => (filter.category ? e.category === filter.category : true))
      .filter((e) =>
        filter.published === undefined ? true : (e.publishedRevisionId !== null) === filter.published,
      )
      .map((e) => this.withPublished(e));
  }

  async getRevision(id: string) {
    return this.revisions.get(id) ?? null;
  }

  async listRevisions(entryId: string) {
    return [...this.revisions.values()]
      .filter((r) => r.entryId === entryId)
      .sort((a, b) => b.version - a.version);
  }

  async latestRevision(entryId: string) {
    return (await this.listRevisions(entryId))[0] ?? null;
  }

  async createRevision(identity: EntryIdentity, data: NewRevisionData) {
    let entry = this.byKey(identity.key, identity.locale);
    let entryCreated = false;
    if (!entry) {
      const now = this.tick();
      entry = {
        id: randomUUID(),
        ...identity,
        publishedRevisionId: null,
        divergedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.entries.set(entry.id, entry);
      entryCreated = true;
    }
    const last = await this.latestRevision(entry.id);
    const revision: KnowledgeRevision = {
      id: randomUUID(),
      entryId: entry.id,
      version: (last?.version ?? 0) + 1,
      title: data.title,
      body: data.body,
      sourceKind: data.sourceKind,
      sourceUrl: data.sourceUrl,
      sourceRef: data.sourceRef,
      contentHash: data.contentHash,
      status: 'DRAFT',
      authorId: data.authorId,
      approvedById: null,
      approvedAt: null,
      publishedAt: null,
      lastVerifiedAt: data.lastVerifiedAt,
      contentFlags: data.contentFlags,
      acknowledgedFlags: [],
      createdAt: this.tick(),
    };
    this.revisions.set(revision.id, revision);
    return { entry, revision, entryCreated };
  }

  async transitionRevision(
    id: string,
    from: readonly KnowledgeRevisionStatus[],
    to: KnowledgeRevisionStatus,
    patch: Partial<Pick<KnowledgeRevision, 'approvedById' | 'approvedAt' | 'acknowledgedFlags'>> = {},
  ) {
    const current = this.revisions.get(id);
    if (!current || !from.includes(current.status)) return null;
    const next = { ...current, ...patch, status: to };
    this.revisions.set(id, next);
    return next;
  }

  async supersedeOlderDrafts(entryId: string, exceptRevisionId: string) {
    const ids: string[] = [];
    for (const revision of this.revisions.values()) {
      if (revision.entryId === entryId && revision.id !== exceptRevisionId && revision.status === 'DRAFT') {
        this.revisions.set(revision.id, { ...revision, status: 'SUPERSEDED' });
        ids.push(revision.id);
      }
    }
    return ids;
  }

  async publish(entryId: string, revisionId: string, at: Date) {
    const target = this.revisions.get(revisionId);
    const entry = this.entries.get(entryId);
    if (!target || !entry || target.entryId !== entryId || target.status !== 'APPROVED') return null;
    for (const revision of this.revisions.values()) {
      if (revision.entryId === entryId && revision.status === 'PUBLISHED') {
        this.revisions.set(revision.id, { ...revision, status: 'SUPERSEDED' });
      }
    }
    const published = { ...target, status: 'PUBLISHED' as const, publishedAt: at };
    this.revisions.set(revisionId, published);
    this.entries.set(entryId, { ...entry, publishedRevisionId: revisionId });
    return published;
  }

  async unpublish(entryId: string, _at: Date) {
    const entry = this.entries.get(entryId);
    if (!entry?.publishedRevisionId) return null;
    const current = this.revisions.get(entry.publishedRevisionId);
    this.entries.set(entryId, { ...entry, publishedRevisionId: null });
    if (!current || current.status !== 'PUBLISHED') return null;
    const archived = { ...current, status: 'ARCHIVED' as const };
    this.revisions.set(current.id, archived);
    return archived;
  }

  async markVerified(revisionId: string, at: Date) {
    const current = this.revisions.get(revisionId);
    if (current) this.revisions.set(revisionId, { ...current, lastVerifiedAt: at });
  }

  async setDiverged(entryId: string, at: Date | null) {
    const entry = this.entries.get(entryId);
    if (entry) this.entries.set(entryId, { ...entry, divergedAt: at });
  }

  async appendAudit(event: AuditEventInput) {
    this.audit.push({
      id: randomUUID(),
      entryId: event.entryId,
      revisionId: event.revisionId,
      action: event.action,
      actorId: event.actorId,
      // Test double only: the shape is closed and JSON-safe by construction.
      detail: event.detail as Prisma.JsonObject,
      createdAt: this.tick(),
    });
  }

  async listAudit(filter: { entryId?: string; limit: number }) {
    return this.audit
      .filter((event) => (filter.entryId ? event.entryId === filter.entryId : true))
      .slice(-filter.limit)
      .reverse();
  }
}
