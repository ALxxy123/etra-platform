import {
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
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ChatService } from './chat.service';
import { RequestChatUploadDto, SendMessageDto, StartConversationDto } from './dto/chat.dto';

const CHAT_ROLES = [ROLES.ADMIN, ROLES.MENTOR, ROLES.STUDENT] as const;

@ApiTags('chat')
@ApiBearerAuth()
@Roles(...CHAT_ROLES)
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('conversations')
  list(@CurrentUser() user: AuthUser) {
    return this.chat.listMine(user);
  }

  /** من يستطيع المستخدم أن يبدأ محادثة معه — للطالب: مرشدو معسكراته. */
  @Get('contacts')
  contacts(@CurrentUser() user: AuthUser) {
    return this.chat.contacts(user);
  }

  @Post('conversations')
  start(@CurrentUser() user: AuthUser, @Body() dto: StartConversationDto) {
    return this.chat.start(user, dto);
  }

  @Delete('messages/:id')
  deleteMessage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.chat.deleteMessage(user, id);
  }

  /** مرفق في الدرج لم يُرسل بعد — يزيله صاحبه فيُحذف ملفه. */
  @Delete('attachments/:id')
  discardAttachment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.chat.discardUpload(user, id);
  }

  @Get('conversations/:id')
  getOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chat.getOne(user, id);
  }

  @Get('conversations/:id/messages')
  messages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('before') before?: string,
  ) {
    return this.chat.listMessages(user, id, before);
  }

  @Post('conversations/:id/messages')
  send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chat.sendMessage(user, id, dto);
  }

  /**
   * تذكرة رفع صورة أو مقطع: يرفع المتصفّح الملف إلى التخزين مباشرةً، ثم
   * يرسل معرّف المرفق مع الرسالة (ttachmentIds).
   */
  @Post('conversations/:id/attachments')
  requestUpload(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestChatUploadDto,
  ) {
    return this.chat.requestUpload(user, id, dto);
  }

  @Patch('conversations/:id/read')
  markRead(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.chat.markRead(user, id);
  }
}
