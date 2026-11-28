import {
  BadRequestException, Controller, DefaultValuePipe, Get, NotFoundException,
  Param, ParseIntPipe, ParseUUIDPipe, Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { Prisma } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { PrismaService } from '../../database/prisma/prisma.service';
import { ChatMediaService } from './chat-media.service';

const USER = { id: true, fullName: true, role: true, avatarUrl: true } as const;

function validPage(page: number): number {
  if (!Number.isInteger(page) || page < 1 || page > 100000) {
    throw new BadRequestException('رقم الصفحة غير صالح');
  }
  return page;
}

/** Dedicated read-only oversight; never joins the admin or changes read receipts. */
@ApiTags('chat-admin')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('chat/admin')
export class AdminChatController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: ChatMediaService,
  ) {}

  @Get('conversations')
  async list(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('search') search = '',
    @Query('status') status = 'all',
  ) {
    validPage(page);
    if (typeof search !== 'string' || search.length > 100 ||
        !['all', 'active', 'deleted'].includes(status)) {
      throw new BadRequestException('معايير البحث غير صالحة');
    }
    const query = search.trim();
    const where: Prisma.ConversationWhereInput = {
      // محادثة بلا رسائل (فُتحت ولم يُكتب فيها) لا شيء فيها يُراجَع.
      messages: { some: {} },
      ...(status === 'active' ? { deletedAt: null } : {}),
      ...(status === 'deleted' ? { deletedAt: { not: null } } : {}),
      ...(query ? { OR: [
        { subject: { contains: query, mode: 'insensitive' } },
        { participants: { some: { user: { fullName: { contains: query, mode: 'insensitive' } } } } },
        { participants: { some: { user: { email: { contains: query, mode: 'insensitive' } } } } },
        { messages: { some: { body: { contains: query, mode: 'insensitive' } } } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.conversation.findMany({
        where, skip: (page - 1) * 25, take: 25,
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
        select: {
          id: true, subject: true, createdAt: true, lastMessageAt: true, deletedAt: true,
          participants: { select: { user: { select: USER } } },
          _count: { select: { messages: true } },
          messages: { take: 1, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            select: { body: true, deletedAt: true, attachments: { select: { kind: true } } } },
        },
      }),
      this.prisma.conversation.count({ where }),
    ]);
    return { items, total, page, totalPages: Math.max(1, Math.ceil(total / 25)) };
  }

  @Get('conversations/:id')
  async detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  ) {
    validPage(page);
    const conversation = await this.prisma.conversation.findUnique({
      where: { id },
      select: { id: true, subject: true, deletedAt: true,
        participants: { select: { user: { select: USER } } } },
    });
    if (!conversation) throw new NotFoundException('المحادثة غير موجودة');
    const [items, total] = await this.prisma.$transaction([
      this.prisma.message.findMany({
        where: { conversationId: id }, skip: (page - 1) * 50, take: 50,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, body: true, createdAt: true, deletedAt: true,
          sender: { select: USER },
          // الإشراف يشمل الوسائط، والمحذوف منها أيضاً — كالنص تماماً.
          attachments: { orderBy: { createdAt: 'asc' }, select: {
            id: true, kind: true, contentType: true, size: true, fileName: true,
            width: true, height: true, durationMs: true, storageKey: true } } },
      }),
      this.prisma.message.count({ where: { conversationId: id } }),
    ]);
    const presented = await Promise.all(items.reverse().map(async ({ attachments, ...message }) => ({
      ...message,
      attachments: await this.media.present(attachments),
    })));
    return { conversation, items: presented, total, page,
      totalPages: Math.max(1, Math.ceil(total / 50)) };
  }
}
