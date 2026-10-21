import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  SYNC_MANIFEST_URL,
  SYNC_PAGE_TARGETS,
  SourceFetchError,
  SourceNotAllowedError,
  fetchPublicSource,
  interpretSource,
  type FetchLike,
} from './knowledge-source';
import { KnowledgeService, type IngestOutcome } from './knowledge.service';

export const KNOWLEDGE_FETCH = Symbol('KNOWLEDGE_FETCH');

export type SyncSourceResult =
  | { url: string; result: 'ingested'; created: number; changed: number; unchanged: number; refused: number }
  | { url: string; result: 'unrenderable_shell' }
  | { url: string; result: 'invalid'; reason: string }
  | { url: string; result: 'fetch_failed'; reason: string };

/**
 * Pulls PUBLIC etra.sa content into DRAFT revisions. It cannot publish, cannot reach any URL outside
 * the allowlist in `knowledge-source.ts`, and never touches authenticated pages or user data.
 *
 * Two source kinds, tried in order for each run:
 *  1. the public JSON manifest (the intended channel; absent until the site publishes it);
 *  2. the individual public pages, accepted only if they contain real server-rendered text. A
 *     client-rendered shell is recorded as skipped, never turned into "knowledge".
 */
@Injectable()
export class KnowledgeSyncService {
  constructor(
    private readonly knowledge: KnowledgeService,
    @Inject(KNOWLEDGE_FETCH) private readonly fetchImpl: FetchLike,
  ) {}

  async syncPublicSources(actorId: string | null, now = new Date()): Promise<SyncSourceResult[]> {
    const results: SyncSourceResult[] = [];
    const manifest = await this.syncOne(SYNC_MANIFEST_URL, actorId, now);
    results.push(manifest);
    // Only fall back to scraping individual pages when no manifest is available.
    if (manifest.result !== 'ingested') {
      for (const target of SYNC_PAGE_TARGETS) {
        results.push(await this.syncOne(target.url, actorId, now));
      }
    }
    return results;
  }

  private async syncOne(url: string, actorId: string | null, now: Date): Promise<SyncSourceResult> {
    let interpreted;
    try {
      const fetched = await fetchPublicSource(url, this.fetchImpl);
      interpreted = interpretSource(fetched);
    } catch (error) {
      const reason =
        error instanceof SourceFetchError || error instanceof SourceNotAllowedError
          ? error.message
          : 'unexpected_error';
      await this.skipped(url, reason, actorId);
      return { url, result: 'fetch_failed', reason };
    }

    if (interpreted.kind === 'unrenderable_shell') {
      await this.skipped(url, 'unrenderable_shell', actorId);
      return { url, result: 'unrenderable_shell' };
    }
    if (interpreted.kind === 'invalid') {
      await this.skipped(url, interpreted.reason, actorId);
      return { url, result: 'invalid', reason: interpreted.reason };
    }

    const actor = { id: actorId };
    const outcomes: IngestOutcome[] = [];
    let refused = 0;
    if (interpreted.kind === 'manifest') {
      for (const page of interpreted.pages) {
        try {
          outcomes.push(
            await this.knowledge.ingest(
              {
                key: page.key,
                locale: page.locale,
                category: page.category,
                title: page.title,
                body: page.text,
                sourceUrl: page.sourceUrl,
                sourceRef: page.sourceFile ?? null,
              },
              'PUBLIC_SITE_SYNC',
              actor,
              now,
            ),
          );
        } catch (error) {
          // One unacceptable page (e.g. credential-looking text) must not block the others. Only the
          // closed reason is recorded, never the page text.
          if (!(error instanceof BadRequestException)) throw error;
          refused++;
          await this.skipped(`${page.sourceUrl}#${page.key}`, error.message, actorId);
        }
      }
    } else {
      const target = SYNC_PAGE_TARGETS.find((candidate) => candidate.url === interpreted.url);
      if (!target) {
        await this.skipped(url, 'no_target_mapping', actorId);
        return { url, result: 'invalid', reason: 'no_target_mapping' };
      }
      outcomes.push(
        await this.knowledge.ingest(
          {
            key: target.key,
            locale: target.locale,
            category: target.category,
            title: interpreted.title || target.key,
            body: interpreted.text,
            sourceUrl: target.url,
            sourceRef: null,
          },
          'PUBLIC_SITE_SYNC',
          actor,
          now,
        ),
      );
    }
    const count = (kind: IngestOutcome['outcome']) => outcomes.filter((o) => o.outcome === kind).length;
    return {
      url,
      result: 'ingested',
      created: count('created'),
      changed: count('changed'),
      unchanged: count('unchanged'),
      refused,
    };
  }

  private skipped(url: string, reason: string, actorId: string | null) {
    return this.knowledge.recordEvent({
      action: 'SYNC_SKIPPED',
      entryId: null,
      revisionId: null,
      actorId,
      detail: { url, reason },
    });
  }
}
