import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  ApproveDto,
  AnswerableQueryDto,
  CreateDraftDto,
  ImportDto,
  ListEntriesQueryDto,
  RejectDto,
} from './dto/knowledge.dto';
import { KnowledgeSyncService } from './knowledge-sync.service';
import { SourceNotAllowedError, assertAllowedSourceUrl } from './knowledge-source';
import { KnowledgeService } from './knowledge.service';

/** Provenance links must be public etra.sa pages from the synchronizer's allowlist. */
function checkedSourceUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return assertAllowedSourceUrl(url).toString();
  } catch (error) {
    if (error instanceof SourceNotAllowedError) throw new BadRequestException(error.message);
    throw error;
  }
}

/**
 * Admin-only management of the support knowledge base. There is deliberately no public or student
 * route: customers never read this table, and the assistant reads it only through
 * `KnowledgeService.getAnswerable`, which hides everything that is not published and verified.
 */
@ApiTags('knowledge-internal')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('admin/knowledge')
export class KnowledgeController {
  constructor(
    private readonly knowledge: KnowledgeService,
    private readonly sync: KnowledgeSyncService,
  ) {}

  @Get('entries')
  entries(@Query() query: ListEntriesQueryDto) {
    return this.knowledge.listEntries({
      locale: query.locale,
      category: query.category,
      published: query.published === undefined ? undefined : query.published === 'true',
    });
  }

  @Get('entries/:id')
  entry(@Param('id', ParseUUIDPipe) id: string) {
    return this.knowledge.getEntry(id);
  }

  /** What the assistant would be allowed to use right now for this topic (preview for reviewers). */
  @Get('answerable')
  answerable(@Query() query: AnswerableQueryDto) {
    return this.knowledge.getAnswerable(query.key, query.locale);
  }

  @Get('audit')
  audit(@Query('entryId') entryId?: string) {
    return this.knowledge.listAudit(entryId, 100);
  }

  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('drafts')
  createDraft(@CurrentUser() user: AuthUser, @Body() dto: CreateDraftDto) {
    return this.knowledge.createDraft(
      { ...dto, sourceUrl: checkedSourceUrl(dto.sourceUrl) },
      { id: user.id },
    );
  }

  @Post('revisions/:id/submit')
  submit(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.knowledge.submit(id, { id: user.id });
  }

  @Post('revisions/:id/approve')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDto,
  ) {
    return this.knowledge.approve(id, { id: user.id }, dto);
  }

  @Post('revisions/:id/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDto,
  ) {
    return this.knowledge.reject(id, { id: user.id }, dto.reason);
  }

  @Post('revisions/:id/publish')
  publish(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.knowledge.publish(id, { id: user.id });
  }

  @Post('entries/:id/archive')
  archive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.knowledge.archive(id, { id: user.id });
  }

  @Post('entries/:id/verify')
  async verify(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.knowledge.verifyPublished(id, { id: user.id });
    return { verified: true };
  }

  /** Output of scripts/kb-extract-public-sources.mjs. Creates DRAFT revisions only. */
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('import')
  async importExtracted(@CurrentUser() user: AuthUser, @Body() dto: ImportDto) {
    const results = [];
    for (const page of dto.pages) {
      results.push(
        await this.knowledge.ingest(
          {
            key: page.key,
            locale: page.locale,
            category: page.category,
            title: page.title,
            body: page.text,
            sourceUrl: checkedSourceUrl(page.sourceUrl),
            sourceRef: page.sourceFile ?? null,
          },
          'REPOSITORY_EXTRACT',
          // The admin is recorded in the audit trail; the revision itself has no human author, so any other
          // admin may approve it.
          { id: user.id },
        ),
      );
    }
    return { imported: results.length, results };
  }

  /** Fetches the allowlisted public sources and files DRAFT revisions for anything that changed. */
  @Throttle({ default: { ttl: 60_000, limit: 2 } })
  @Post('sync')
  runSync(@CurrentUser() user: AuthUser) {
    return this.sync.syncPublicSources(user.id);
  }
}
