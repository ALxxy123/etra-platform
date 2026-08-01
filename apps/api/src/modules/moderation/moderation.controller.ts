import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ROLES } from '@etra/constants';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModerationService } from './moderation.service';

class BannedWordsDto extends createZodDto(
  z.object({
    words: z.array(z.string().trim().min(2).max(64)).max(500),
  }),
) {}

@ApiTags('moderation')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('moderation/admin')
export class ModerationController {
  constructor(private readonly moderation: ModerationService) {}

  @Get('banned-words')
  async list() {
    return { words: await this.moderation.list() };
  }

  @Put('banned-words')
  async replace(@Body() dto: BannedWordsDto) {
    return { words: await this.moderation.replace(dto.words) };
  }
}
