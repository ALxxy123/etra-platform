import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import {
  CreateSuggestionDto,
  ListSuggestionsQueryDto,
  UpdateSuggestionDto,
} from './dto/suggestion.dto';
import { SuggestionsService } from './suggestions.service';

@ApiTags('suggestions')
@ApiBearerAuth()
@Controller('suggestions')
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  /**
   * عام: يكتبه **أي شخص** من ودجت الدعم — بحساب أو بدونه.
   *
   * `@Public` وحده يجعل الحارس العام يعود مبكراً فلا يعمل passport ويبقى
   * `user` فارغاً حتى لمن أرسل رمزاً صالحاً، فيُنسب اقتراح مستخدمٍ داخل
   * المنصّة إلى مجهول. `OptionalJwtAuthGuard` يملأ المستخدم حين يوجد.
   *
   * ومُقيَّد بشدّة: مسار كتابة عام بلا مصادقة، فبلا حدّ يُغرق جدول الاقتراحات
   * ويُغرق الأدمن بإشعارات — على غرار `POST /mentor-applications`.
   */
  @Public()
  @UseGuards(OptionalJwtAuthGuard)
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  @Post()
  submit(@Body() dto: CreateSuggestionDto, @CurrentUser() user?: AuthUser) {
    return this.suggestions.submit(dto, user?.id);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin')
  list(@Query() query: ListSuggestionsQueryDto) {
    return this.suggestions.list(query);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/summary')
  summary() {
    return this.suggestions.summary();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.suggestions.getOrThrow(id);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/:id')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSuggestionDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.suggestions.review(id, dto, adminId);
  }
}
