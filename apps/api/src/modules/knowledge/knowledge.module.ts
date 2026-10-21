import { Module } from '@nestjs/common';
import { KnowledgeController } from './knowledge.controller';
import { KNOWLEDGE_FETCH, KnowledgeSyncService } from './knowledge-sync.service';
import { PrismaKnowledgeRepository } from './knowledge.prisma.repository';
import { KNOWLEDGE_REPOSITORY } from './knowledge.repository';
import { KnowledgeService } from './knowledge.service';

/**
 * Support knowledge base (Phase 3B). Admin-managed, versioned, human-approved, multilingual.
 * Not connected to the AI module yet: nothing here makes a model call or sends any message.
 */
@Module({
  controllers: [KnowledgeController],
  providers: [
    KnowledgeService,
    KnowledgeSyncService,
    { provide: KNOWLEDGE_REPOSITORY, useClass: PrismaKnowledgeRepository },
    // Injected so tests never touch the network; production uses the platform fetch.
    { provide: KNOWLEDGE_FETCH, useValue: (input: string, init: RequestInit) => fetch(input, init) },
  ],
  exports: [KnowledgeService],
})
export class KnowledgeModule {}
