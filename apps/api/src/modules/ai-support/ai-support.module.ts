import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { AiSupportController } from './ai-support.controller';
import { AiSupportService } from './ai-support.service';
import { LlmClient, OpenRouterClient } from './openrouter.client';
import { LessonTutorController } from './lesson-tutor.controller';
import { LessonTutorService } from './lesson-tutor.service';

@Module({
  imports: [CoursesModule, KnowledgeModule],
  controllers: [AiSupportController, LessonTutorController],
  providers: [
    OpenRouterClient,
    { provide: LlmClient, useExisting: OpenRouterClient },
    AiSupportService,
    LessonTutorService,
  ],
})
export class AiSupportModule {}
