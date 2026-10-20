import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { AiSupportController } from './ai-support.controller';
import { AiSupportService } from './ai-support.service';
import { LlmClient, OpenRouterClient } from './openrouter.client';

@Module({
  imports: [CoursesModule],
  controllers: [AiSupportController],
  providers: [
    OpenRouterClient,
    { provide: LlmClient, useExisting: OpenRouterClient },
    AiSupportService,
  ],
})
export class AiSupportModule {}
