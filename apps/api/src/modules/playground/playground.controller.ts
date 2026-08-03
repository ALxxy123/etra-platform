import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PlaygroundService } from './playground.service';
import { PLAYGROUND_LANGUAGES, SaveSnippetDto } from './dto/playground.dto';

@ApiTags('playground')
@ApiBearerAuth()
@Roles(ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT)
@Controller('playground')
export class PlaygroundController {
  constructor(private readonly playground: PlaygroundService) {}

  /** اللغات التي يعرف المحرر تشغيلها — العميل يبني قائمته منها لا من ثابت لديه. */
  @Get('languages')
  languages() {
    return PLAYGROUND_LANGUAGES;
  }

  @Get('snippets')
  listMine(@CurrentUser('id') userId: string) {
    return this.playground.listMine(userId);
  }

  @Get('snippet')
  find(
    @CurrentUser() user: AuthUser,
    @Query('lessonId') lessonId?: string,
    @Query('language') language = 'python',
  ) {
    return this.playground.find(user, lessonId, language);
  }

  @Put('snippet')
  save(@CurrentUser() user: AuthUser, @Body() dto: SaveSnippetDto) {
    return this.playground.save(user, dto);
  }

  @Delete('snippets/:id')
  remove(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.playground.remove(userId, id);
  }
}
