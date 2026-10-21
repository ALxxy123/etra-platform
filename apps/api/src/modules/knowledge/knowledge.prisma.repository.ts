import { Injectable } from '@nestjs/common';
import type {
  KnowledgeAuditEvent,
  KnowledgeEntry,
  KnowledgeRevision,
  KnowledgeRevisionStatus,
} from '@prisma/client';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import type {
  AuditEventInput,
  EntryIdentity,
  EntryListFilter,
  EntryWithPublished,
  IKnowledgeRepository,
  NewRevisionData,
} from './knowledge.repository';

const WITH_PUBLISHED = { publishedRevision: true } as const;

@Injectable()
export class PrismaKnowledgeRepository implements IKnowledgeRepository {
  constructor(private readonly prisma: PrismaService) {}

  findEntryByKey(key: string, locale: string): Promise<EntryWithPublished | null> {
    return this.prisma.knowledgeEntry.findUnique({
      where: { key_locale: { key, locale } },
      include: WITH_PUBLISHED,
    });
  }

  findEntryById(id: string): Promise<EntryWithPublished | null> {
    return this.prisma.knowledgeEntry.findUnique({ where: { id }, include: WITH_PUBLISHED });
  }

  async publishedLocalesOf(key: string): Promise<string[]> {
    const rows = await this.prisma.knowledgeEntry.findMany({
      where: { key, publishedRevisionId: { not: null } },
      select: { locale: true },
      orderBy: { locale: 'asc' },
    });
    return rows.map((row) => row.locale);
  }

  listEntries(filter: EntryListFilter): Promise<EntryWithPublished[]> {
    return this.prisma.knowledgeEntry.findMany({
      where: {
        ...(filter.locale ? { locale: filter.locale } : {}),
        ...(filter.category ? { category: filter.category } : {}),
        ...(filter.published === undefined
          ? {}
          : { publishedRevisionId: filter.published ? { not: null } : null }),
      },
      include: WITH_PUBLISHED,
      orderBy: [{ key: 'asc' }, { locale: 'asc' }],
      take: 500,
    });
  }

  getRevision(id: string): Promise<KnowledgeRevision | null> {
    return this.prisma.knowledgeRevision.findUnique({ where: { id } });
  }

  listRevisions(entryId: string): Promise<KnowledgeRevision[]> {
    return this.prisma.knowledgeRevision.findMany({
      where: { entryId },
      orderBy: { version: 'desc' },
      take: 200,
    });
  }

  latestRevision(entryId: string): Promise<KnowledgeRevision | null> {
    return this.prisma.knowledgeRevision.findFirst({
      where: { entryId },
      orderBy: { version: 'desc' },
    });
  }

  async createRevision(
    identity: EntryIdentity,
    data: NewRevisionData,
  ): Promise<{ entry: KnowledgeEntry; revision: KnowledgeRevision; entryCreated: boolean }> {
    // Writers for the same entry are serialised by a row lock taken BEFORE the next version number is
    // read, so numbers are allocated one after another instead of colliding on the (entryId, version)
    // unique index. The transaction is database-only and short; no network call happens while it is held.
    // The one remaining race is two writers creating the same brand-new (key, locale): the loser fails on
    // the unique index when the winner commits, retries, and then finds the entry and takes the lock.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          let entryCreated = false;
          let entry = await tx.knowledgeEntry.findUnique({
            where: { key_locale: { key: identity.key, locale: identity.locale } },
          });
          if (!entry) {
            entry = await tx.knowledgeEntry.create({ data: identity });
            entryCreated = true;
          }
          await this.lockEntry(tx, entry.id);
          const last = await tx.knowledgeRevision.findFirst({
            where: { entryId: entry.id },
            orderBy: { version: 'desc' },
            select: { version: true },
          });
          const revision = await tx.knowledgeRevision.create({
            data: { ...data, entryId: entry.id, version: (last?.version ?? 0) + 1 },
          });
          return { entry, revision, entryCreated };
        });
      } catch (error) {
        const uniqueViolation =
          error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
        if (!uniqueViolation || attempt === 2) throw error;
      }
    }
    throw new Error('unreachable');
  }

  async transitionRevision(
    id: string,
    from: readonly KnowledgeRevisionStatus[],
    to: KnowledgeRevisionStatus,
    patch: Partial<Pick<KnowledgeRevision, 'approvedById' | 'approvedAt' | 'acknowledgedFlags'>> = {},
  ): Promise<KnowledgeRevision | null> {
    const result = await this.prisma.knowledgeRevision.updateMany({
      where: { id, status: { in: [...from] } },
      data: { status: to, ...patch },
    });
    return result.count === 1 ? this.getRevision(id) : null;
  }

  supersedeOlderDrafts(entryId: string, exceptRevisionId: string): Promise<string[]> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockEntry(tx, entryId);
      // Only DRAFTs: an IN_REVIEW or APPROVED revision carries human review work and is never discarded here.
      const drafts = await tx.knowledgeRevision.findMany({
        where: { entryId, id: { not: exceptRevisionId }, status: 'DRAFT' },
        select: { id: true },
      });
      const ids = drafts.map((draft) => draft.id);
      if (ids.length > 0) {
        await tx.knowledgeRevision.updateMany({
          where: { id: { in: ids }, status: 'DRAFT' },
          data: { status: 'SUPERSEDED' },
        });
      }
      return ids;
    });
  }

  /** Row lock on the entry for the rest of the transaction: one writer at a time per topic. */
  private async lockEntry(tx: Prisma.TransactionClient, entryId: string): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "knowledge_entries" WHERE "id" = ${entryId}::uuid FOR UPDATE`;
  }

  publish(entryId: string, revisionId: string, at: Date): Promise<KnowledgeRevision | null> {
    return this.prisma.$transaction(async (tx) => {
      // Two different approved revisions of one entry published at once must not both end up PUBLISHED.
      await this.lockEntry(tx, entryId);
      const target = await tx.knowledgeRevision.updateMany({
        where: { id: revisionId, entryId, status: 'APPROVED' },
        data: { status: 'PUBLISHED', publishedAt: at },
      });
      if (target.count !== 1) return null;
      // Retire whatever was published before; the unique pointer below guarantees a single winner.
      await tx.knowledgeRevision.updateMany({
        where: { entryId, id: { not: revisionId }, status: 'PUBLISHED' },
        data: { status: 'SUPERSEDED' },
      });
      await tx.knowledgeEntry.update({
        where: { id: entryId },
        data: { publishedRevisionId: revisionId },
      });
      return tx.knowledgeRevision.findUnique({ where: { id: revisionId } });
    });
  }

  unpublish(entryId: string, _at: Date): Promise<KnowledgeRevision | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockEntry(tx, entryId);
      const entry = await tx.knowledgeEntry.findUnique({ where: { id: entryId } });
      if (!entry?.publishedRevisionId) return null;
      const archived = await tx.knowledgeRevision.updateMany({
        where: { id: entry.publishedRevisionId, status: 'PUBLISHED' },
        data: { status: 'ARCHIVED' },
      });
      await tx.knowledgeEntry.update({ where: { id: entryId }, data: { publishedRevisionId: null } });
      return archived.count === 1
        ? tx.knowledgeRevision.findUnique({ where: { id: entry.publishedRevisionId } })
        : null;
    });
  }

  async markVerified(revisionId: string, at: Date): Promise<void> {
    await this.prisma.knowledgeRevision.update({
      where: { id: revisionId },
      data: { lastVerifiedAt: at },
    });
  }

  async setDiverged(entryId: string, at: Date | null): Promise<void> {
    await this.prisma.knowledgeEntry.update({ where: { id: entryId }, data: { divergedAt: at } });
  }

  async appendAudit(event: AuditEventInput): Promise<void> {
    await this.prisma.knowledgeAuditEvent.create({ data: event });
  }

  listAudit(filter: { entryId?: string; limit: number }): Promise<KnowledgeAuditEvent[]> {
    return this.prisma.knowledgeAuditEvent.findMany({
      where: filter.entryId ? { entryId: filter.entryId } : {},
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(filter.limit, 1), 200),
    });
  }
}
