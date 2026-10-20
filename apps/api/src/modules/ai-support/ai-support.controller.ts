import {
  BadRequestException,
  Body,
  Controller,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { z } from 'zod';
import { Roles } from '../../common/decorators/roles.decorator';
import { AiSupportService } from './ai-support.service';
import { LANGUAGE_CODES } from './language';

const requestSchema = z
  .object({
    question: z.string().trim().min(3).max(1000),
    // Conversation-scoped presentation preference only; never affects authorization or tools.
    conversationLanguage: z.enum(LANGUAGE_CODES).optional(),
  })
  .strict();

@ApiTags('ai-support-internal')
@ApiBearerAuth()
@Controller('admin/ai-support')
export class AiSupportController {
  constructor(
    private readonly config: ConfigService,
    private readonly support: AiSupportService,
  ) {}

  @Roles(ROLES.ADMIN)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('test')
  async test(@Body() body: unknown) {
    // Intentional 404 while switched off: no callable endpoint for customers.
    if (this.config.get<string>('AI_SUPPORT_MODE') !== 'test') {
      throw new NotFoundException();
    }
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException('طلب غير صالح');
    }
    return this.support.ask(parsed.data.question, {
      conversationLanguage: parsed.data.conversationLanguage,
    });
  }
}
