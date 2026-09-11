import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  RetryMessageDto,
  SetRuleDto,
  TestMessageDto,
  UnsubscribeDto,
  UpdatePreferencesDto,
  listMessagesSchema,
} from './dto/lifecycle.dto';
import { LifecycleService } from './lifecycle.service';

@ApiTags('lifecycle')
@ApiBearerAuth()
@Controller('lifecycle')
export class LifecycleController {
  constructor(private readonly lifecycle: LifecycleService) {}

  // ───────────────────────── تفضيلات المستخدم ─────────────────────────

  @Get('preferences')
  preferences(@CurrentUser('id') userId: string) {
    return this.lifecycle.preferences(userId);
  }

  @Patch('preferences')
  updatePreferences(@CurrentUser('id') userId: string, @Body() dto: UpdatePreferencesDto) {
    return this.lifecycle.setPreferences(userId, dto);
  }

  /**
   * الإيقاف من رابط البريد بلا تسجيل دخول. القراءة (GET) لا تغيّر شيئاً —
   * ماسحات الروابط في عملاء البريد تفتح الروابط آلياً، فالإيقاف يتطلب
   * تأكيداً صريحاً (POST) من الصفحة.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Get('unsubscribe')
  checkUnsubscribe(@Query('token') token?: string) {
    return { valid: true, key: this.lifecycle.verifyToken(token ?? '').key };
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('unsubscribe')
  unsubscribe(@Body() dto: UnsubscribeDto) {
    return this.lifecycle.unsubscribe(dto.token);
  }

  // ─────────────────────────────── الإدارة ───────────────────────────────

  @Roles(ROLES.ADMIN)
  @Get('admin/overview')
  overview() {
    return this.lifecycle.overview();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/messages')
  messages(@Query() query: Record<string, unknown>) {
    const parsed = listMessagesSchema.safeParse(query);
    if (!parsed.success) throw new BadRequestException('مرشّحات السجل غير صالحة');
    return this.lifecycle.listMessages(parsed.data);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/rules/:kind')
  setRule(
    @CurrentUser('id') actorId: string,
    @Param('kind') kind: string,
    @Body() dto: SetRuleDto,
  ) {
    return this.lifecycle.setRule(actorId, kind, dto.enabled, dto.reason);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/preview/:kind')
  preview(@Param('kind') kind: string) {
    return this.lifecycle.preview(kind);
  }

  /** إرسال المعاينة إلى بريد الأدمن نفسه — لا يصل أي مستخدم آخر. */
  @Roles(ROLES.ADMIN)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Post('admin/test')
  sendTest(@CurrentUser('id') adminId: string, @Body() dto: TestMessageDto) {
    return this.lifecycle.sendTest(adminId, dto.kind);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/messages/:id/retry')
  retry(
    @CurrentUser('id') actorId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RetryMessageDto,
  ) {
    return this.lifecycle.retry(actorId, id, dto.reason);
  }
}
