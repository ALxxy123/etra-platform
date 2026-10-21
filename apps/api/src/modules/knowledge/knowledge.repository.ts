import type {
  KnowledgeAuditAction,
  KnowledgeAuditEvent,
  KnowledgeCategory,
  KnowledgeEntry,
  KnowledgeRevision,
  KnowledgeRevisionStatus,
  KnowledgeSensitivity,
  KnowledgeSourceKind,
  Prisma,
} from '@prisma/client';

export const KNOWLEDGE_REPOSITORY = Symbol('KNOWLEDGE_REPOSITORY');

export interface EntryIdentity {
  key: string;
  locale: string;
  category: KnowledgeCategory;
  sensitivity: KnowledgeSensitivity;
}

export interface NewRevisionData {
  title: string;
  body: string;
  sourceKind: KnowledgeSourceKind;
  sourceUrl: string | null;
  sourceRef: string | null;
  contentHash: string;
  authorId: string | null;
  /** null = never verified by a human or a live fetch. */
  lastVerifiedAt: Date | null;
  contentFlags: string[];
}

export type EntryWithPublished = KnowledgeEntry & {
  publishedRevision: KnowledgeRevision | null;
};

export interface EntryListFilter {
  locale?: string;
  category?: KnowledgeCategory;
  /** Only entries that currently have (true) or lack (false) a published revision. */
  published?: boolean;
}

export interface AuditEventInput {
  action: KnowledgeAuditAction;
  entryId: string | null;
  revisionId: string | null;
  actorId: string | null;
  detail: Prisma.InputJsonObject;
}

/**
 * Storage contract for the knowledge base. The service depends on this interface only, so every
 * rule (maker-checker, flags, staleness, divergence) is unit-tested without a database.
 *
 * Mutations that must be atomic or race-safe are single methods here, not sequences in the service.
 */
export interface IKnowledgeRepository {
  findEntryByKey(key: string, locale: string): Promise<EntryWithPublished | null>;
  findEntryById(id: string): Promise<EntryWithPublished | null>;
  /** Other locales that have a published revision for the same key (never translated automatically). */
  publishedLocalesOf(key: string): Promise<string[]>;
  listEntries(filter: EntryListFilter): Promise<EntryWithPublished[]>;
  getRevision(id: string): Promise<KnowledgeRevision | null>;
  listRevisions(entryId: string): Promise<KnowledgeRevision[]>;
  latestRevision(entryId: string): Promise<KnowledgeRevision | null>;

  /** Creates the entry if missing and appends the next version, atomically. */
  createRevision(
    identity: EntryIdentity,
    data: NewRevisionData,
  ): Promise<{ entry: KnowledgeEntry; revision: KnowledgeRevision; entryCreated: boolean }>;

  /** Compare-and-set: applies `patch` only if the revision is currently in one of `from`. */
  transitionRevision(
    id: string,
    from: readonly KnowledgeRevisionStatus[],
    to: KnowledgeRevisionStatus,
    patch?: Partial<Pick<KnowledgeRevision, 'approvedById' | 'approvedAt' | 'acknowledgedFlags'>>,
  ): Promise<KnowledgeRevision | null>;

  /**
   * Marks older DRAFT revisions of an entry as superseded (a newer text arrived) and returns their ids.
   * It NEVER touches IN_REVIEW or APPROVED revisions: those are withdrawn only by an explicit, audited
   * human decision (reject), never as a side effect of an import or a synchronization.
   */
  supersedeOlderDrafts(entryId: string, exceptRevisionId: string): Promise<string[]>;

  /** One transaction: previous published → SUPERSEDED, target → PUBLISHED, entry pointer updated. */
  publish(entryId: string, revisionId: string, at: Date): Promise<KnowledgeRevision | null>;
  /** One transaction: published → ARCHIVED and the entry pointer cleared. */
  unpublish(entryId: string, at: Date): Promise<KnowledgeRevision | null>;

  markVerified(revisionId: string, at: Date): Promise<void>;
  setDiverged(entryId: string, at: Date | null): Promise<void>;

  /** Append-only. There is deliberately no update or delete. */
  appendAudit(event: AuditEventInput): Promise<void>;
  listAudit(filter: { entryId?: string; limit: number }): Promise<KnowledgeAuditEvent[]>;
}
