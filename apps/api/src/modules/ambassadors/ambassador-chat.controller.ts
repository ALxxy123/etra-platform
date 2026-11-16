import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AmbassadorAuditService } from './ambassador-audit.service';
import { AmbassadorChatService, type PageQuery } from './ambassador-chat.service';
import {
  AdminChatSendDto,
  ChatHideDto,
  ChatMuteDto,
  ChatReadDto,
  ChatReportActionDto,
  ChatReportDto,
  ChatResolveDto,
  ChatSendDto,
} from './dto/ambassador.dto';

const MEMBER_ROLES = [ROLES.AMBASSADOR, ROLES.STUDENT, ROLES.MENTOR] as const;

function seqParam(raw: string | undefined, name: string): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 2_000_000_000) {
    throw new BadRequestException(`قيمة ${name} غير صالحة`);
  }
  return value;
}

/** ترحيل بالتسلسل: `before` للأقدم، `after` لما فات أثناء انقطاع الاتصال. */
function pageQuery(before?: string, after?: string, limit?: string): PageQuery {
  const query: PageQuery = {
    before: seqParam(before, 'before'),
    after: seqParam(after, 'after'),
    limit: seqParam(limit, 'limit'),
  };
  if (query.before !== undefined && query.after !== undefined) {
    throw new BadRequestException('استعمل before أو after لا كليهما');
  }
  return query;
}

/**
 * محادثات السفير. **لا مسار هنا يقبل معرّف محادثة**: المجموعة واحدة، والمحادثة
 * الخاصة تُشتقّ من حساب صاحب الجلسة — فلا يوجد معرّف يُغيَّر للوصول إلى محادثة
 * سفير آخر. الأدوار مفتوحة لمن قد يحمل ملف سفير، والخدمة ترفض من لا عضوية له.
 */
@ApiTags('ambassador-chat')
@ApiBearerAuth()
@Roles(...MEMBER_ROLES)
@Controller('ambassadors/chat')
export class AmbassadorChatController {
  constructor(private readonly chat: AmbassadorChatService) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.chat.overview(user);
  }

  @Get('group/messages')
  groupMessages(
    @CurrentUser() user: AuthUser,
    @Query('before') before?: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chat.groupMessages(user, pageQuery(before, after, limit));
  }

  // حدّ عامّ بالعنوان (سفراء قد يتشاركون شبكة واحدة)؛ حدّ الإغراق الفعلي لكل
  // مرسل في الخدمة (`rateDecision`).
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post('group/messages')
  sendToGroup(@CurrentUser() user: AuthUser, @Body() dto: ChatSendDto) {
    return this.chat.sendToGroup(user, dto);
  }

  @Post('group/read')
  readGroup(@CurrentUser() user: AuthUser, @Body() dto: ChatReadDto) {
    return this.chat.markGroupRead(user, dto.seq);
  }

  @Get('direct/messages')
  directMessages(
    @CurrentUser() user: AuthUser,
    @Query('before') before?: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chat.directMessages(user, pageQuery(before, after, limit));
  }

  // حدّ عامّ بالعنوان (سفراء قد يتشاركون شبكة واحدة)؛ حدّ الإغراق الفعلي لكل
  // مرسل في الخدمة (`rateDecision`).
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post('direct/messages')
  sendToAdmins(@CurrentUser() user: AuthUser, @Body() dto: ChatSendDto) {
    return this.chat.sendToAdmins(user, dto);
  }

  @Post('direct/read')
  readDirect(@CurrentUser() user: AuthUser, @Body() dto: ChatReadDto) {
    return this.chat.markDirectRead(user, dto.seq);
  }

  @Delete('messages/:id')
  deleteOwn(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.deleteOwn(user, id);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('messages/:id/report')
  report(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChatReportDto,
  ) {
    return this.chat.report(user, id, dto.reason);
  }
}

/**
 * إشراف الإدارة على المجموعة + صندوق المحادثات الخاصة الموحّد. الحارس هنا
 * (`@Roles(ADMIN)`) والخدمة تعيد الفحص — مسؤول المالية والمرشد والسفير خارجها.
 */
@ApiTags('ambassador-chat-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('ambassadors/admin/chat')
export class AmbassadorAdminChatController {
  constructor(
    private readonly chat: AmbassadorChatService,
    private readonly audit: AmbassadorAuditService,
  ) {}

  @Get('counts')
  counts(@CurrentUser() user: AuthUser) {
    return this.chat.adminCounts(user);
  }

  // ───────────── المجموعة ─────────────

  @Get('group/messages')
  groupMessages(
    @CurrentUser() user: AuthUser,
    @Query('before') before?: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    if (search !== undefined && (typeof search !== 'string' || search.length > 100)) {
      throw new BadRequestException('نص البحث طويل');
    }
    return this.chat.adminGroupMessages(user, { ...pageQuery(before, after, limit), search });
  }

  @Post('group/messages')
  sendToGroup(@CurrentUser() user: AuthUser, @Body() dto: AdminChatSendDto) {
    return this.chat.adminSendToGroup(user, dto);
  }

  @Post('group/read')
  readGroup(@CurrentUser() user: AuthUser, @Body() dto: ChatReadDto) {
    return this.chat.adminMarkGroupRead(user, dto.seq);
  }

  @Get('group/members')
  members(@CurrentUser() user: AuthUser) {
    return this.chat.adminMembers(user);
  }

  @Patch('messages/:id/hide')
  hide(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChatHideDto,
  ) {
    return this.chat.setHidden(user, id, true, dto.reason);
  }

  @Patch('messages/:id/restore')
  restore(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.setHidden(user, id, false);
  }

  @Patch('messages/:id/pin')
  pin(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.setPinned(user, id, true);
  }

  @Patch('messages/:id/unpin')
  unpin(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.setPinned(user, id, false);
  }

  @Post('mutes')
  mute(@CurrentUser() user: AuthUser, @Body() dto: ChatMuteDto) {
    return this.chat.mute(user, dto.userId, dto.minutes, dto.reason);
  }

  @Delete('mutes/:userId')
  unmute(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.chat.unmute(user, userId);
  }

  @Get('reports')
  reports(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    const allowed = ['OPEN', 'ACTIONED', 'DISMISSED'] as const;
    const value = (status ?? 'OPEN') as (typeof allowed)[number];
    if (!allowed.includes(value)) throw new BadRequestException('حالة غير صالحة');
    return this.chat.adminReports(user, value);
  }

  @Patch('reports/:id')
  handleReport(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChatReportActionDto,
  ) {
    return this.chat.handleReport(user, id, dto.status);
  }

  /** سجل إجراءات الإشراف والرسائل الرسمية — يكشف هوية المسؤول للإدارة وحدها. */
  @Get('audit')
  auditLog(@Query('page') page?: string) {
    return this.audit.list({ scope: 'chat', page: seqParam(page, 'page') });
  }

  // ───────────── صندوق محادثات السفراء ─────────────

  @Get('inbox')
  inbox(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('filter') filter?: string,
    @Query('page') page?: string,
  ) {
    const filters = ['all', 'needsReply', 'unread', 'resolved'] as const;
    const value = (filter ?? 'all') as (typeof filters)[number];
    if (!filters.includes(value) || (search !== undefined && (typeof search !== 'string' || search.length > 100))) {
      throw new BadRequestException('معايير البحث غير صالحة');
    }
    return this.chat.inbox(user, { search, filter: value, page: seqParam(page, 'page') });
  }

  @Post('inbox/by-user/:userId')
  threadForUser(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.chat.inboxThreadForUser(user, userId);
  }

  @Get('inbox/:threadId/messages')
  inboxMessages(
    @CurrentUser() user: AuthUser,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @Query('before') before?: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ) {
    return this.chat.inboxMessages(user, threadId, pageQuery(before, after, limit));
  }

  @Post('inbox/:threadId/messages')
  reply(
    @CurrentUser() user: AuthUser,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @Body() dto: ChatSendDto,
  ) {
    return this.chat.adminReply(user, threadId, dto);
  }

  @Post('inbox/:threadId/read')
  inboxRead(
    @CurrentUser() user: AuthUser,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @Body() dto: ChatReadDto,
  ) {
    return this.chat.inboxMarkRead(user, threadId, dto.seq);
  }

  @Patch('inbox/:threadId/resolve')
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('threadId', ParseUUIDPipe) threadId: string,
    @Body() dto: ChatResolveDto,
  ) {
    return this.chat.inboxResolve(user, threadId, dto.resolved);
  }
}
