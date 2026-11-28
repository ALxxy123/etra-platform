import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ChatService } from './chat.service';

const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;

const conversation = {
  id: 'c-1',
  participants: [
    { userId: 'mentor-1', user: { id: 'mentor-1', role: 'MENTOR' } },
    { userId: 'student-1', user: { id: 'student-1', role: 'STUDENT' } },
  ],
};

function build(options: { writable: boolean }) {
  const repository = {
    findById: vi.fn().mockResolvedValue(conversation),
    listForUser: vi.fn().mockResolvedValue([conversation]),
    countUnread: vi.fn().mockResolvedValue(new Map([['c-1', 2]])),
    listMessages: vi.fn().mockResolvedValue([{ id: 'm-1' }]),
    createMessage: vi.fn().mockResolvedValue({ id: 'm-2' }),
    markRead: vi.fn().mockResolvedValue(undefined),
  };
  const access = {
    ensureCanSend: options.writable
      ? vi.fn().mockResolvedValue(undefined)
      : vi.fn().mockRejectedValue(new ForbiddenException('قراءة فقط')),
    writableConversationIds: vi.fn(async () =>
      options.writable ? new Set(['c-1']) : new Set<string>(),
    ),
  };
  const realtime = { emitToUser: vi.fn() };
  const moderation = { findBanned: vi.fn().mockResolvedValue(null) };
  const prisma = { user: { findUnique: vi.fn().mockResolvedValue({ email: 'recipient@example.test', fullName: 'المستلم' }) } };
  const mail = { send: vi.fn().mockResolvedValue(true) };
  const media = {
    createUpload: vi.fn().mockResolvedValue({ attachmentId: 'a-1', uploadUrl: 'https://upload' }),
    assertAttachable: vi.fn().mockResolvedValue(undefined),
    discardPending: vi.fn().mockResolvedValue(undefined),
    present: vi.fn(async (rows: Array<{ id: string; storageKey?: string }>) =>
      rows.map(({ storageKey: _key, ...row }) => ({ ...row, url: 'signed', downloadUrl: 'signed-dl' })),
    ),
  };
  const service = new ChatService(
    repository as never,
    access as never,
    realtime as never,
    moderation as never,
    prisma as never,
    mail as never,
    media as never,
  );
  return { service, repository, access, realtime, prisma, mail, moderation, media };
}

describe('ChatService — المحادثة بعد انتهاء علاقة الإرشاد', () => {
  it('الإرسال يُرفض ولا تُكتب رسالة ولا يُبثّ شيء', async () => {
    const { service, repository, realtime } = build({ writable: false });

    await expect(
      service.sendMessage(MENTOR, 'c-1', { body: 'مرحباً' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.createMessage).not.toHaveBeenCalled();
    expect(realtime.emitToUser).not.toHaveBeenCalled();
  });

  it('السجلّ يبقى للقراءة وتعليمه مقروءاً', async () => {
    const { service, repository } = build({ writable: false });

    await expect(service.listMessages(MENTOR, 'c-1')).resolves.toEqual([{ id: 'm-1', attachments: [] }]);
    await service.markRead(MENTOR, 'c-1');
    expect(repository.markRead).toHaveBeenCalled();
  });

  it('القائمة والمحادثة المفردة تحملان canSend لتخفي الواجهة خانة الكتابة', async () => {
    const closed = build({ writable: false });
    const [row] = await closed.service.listMine(MENTOR);
    expect(row).toMatchObject({ id: 'c-1', unreadCount: 2, canSend: false });
    await expect(closed.service.getOne(MENTOR, 'c-1')).resolves.toMatchObject({
      canSend: false,
    });

    const open = build({ writable: true });
    const [openRow] = await open.service.listMine(MENTOR);
    expect(openRow).toMatchObject({ canSend: true });
  });

  it('الإرسال ضمن علاقة قائمة يكتب ويُبلغ الطرف الآخر', async () => {
    const { service, repository, realtime, access } = build({ writable: true });

    await service.sendMessage(MENTOR, 'c-1', { body: 'مرحباً' });

    expect(access.ensureCanSend).toHaveBeenCalledWith(MENTOR, conversation);
    expect(repository.createMessage).toHaveBeenCalled();
    expect(realtime.emitToUser).toHaveBeenCalledWith(
      'student-1',
      expect.anything(),
      { id: 'm-2', attachments: [] },
    );
  });

  it('غير العضو يُرفض قبل فحص العلاقة', async () => {
    const { service, access } = build({ writable: true });

    await expect(
      service.sendMessage({ id: 'outsider', role: 'MENTOR' } as never, 'c-1', {
        body: 'x',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(access.ensureCanSend).not.toHaveBeenCalled();
  });
});

describe('Chat email notifications', () => {
  it.each([
    ['mentor-1', 'MENTOR', 'student-1', '/student/chat/c-1'],
    ['student-1', 'STUDENT', 'mentor-1', '/mentor/chat/c-1'],
  ])('notifies only the recipient for %s', async (id, role, recipientId, path) => {
    const { service, prisma, mail } = build({ writable: true });
    await service.sendMessage({ id, role } as never, 'c-1', { body: 'private message' });
    expect(prisma.user.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: recipientId }, select: { email: true, fullName: true },
    });
    expect(mail.send).toHaveBeenCalledTimes(1);
    const email = mail.send.mock.calls[0]![0];
    expect(email.to).toBe('recipient@example.test');
    expect(email.text).toContain(path);
    expect(email.html).not.toContain('private message');
  });

  it('does not email on access denial or moderation rejection', async () => {
    const denied = build({ writable: false });
    await expect(denied.service.sendMessage(MENTOR, 'c-1', { body: 'x' })).rejects.toThrow();
    expect(denied.mail.send).not.toHaveBeenCalled();
    const banned = build({ writable: true });
    banned.moderation.findBanned.mockResolvedValue('banned' as never);
    await expect(banned.service.sendMessage(MENTOR, 'c-1', { body: 'x' })).rejects.toThrow();
    expect(banned.mail.send).not.toHaveBeenCalled();
  });

  it('keeps a saved message successful when email fails', async () => {
    const { service, mail, repository } = build({ writable: true });
    mail.send.mockRejectedValue(new Error('mail down'));
    await expect(service.sendMessage(MENTOR, 'c-1', { body: 'x' })).resolves.toEqual({ id: 'm-2', attachments: [] });
    expect(repository.createMessage).toHaveBeenCalledTimes(1);
  });
});

describe('ChatService — وسائط المحادثة', () => {
  it('رسالة وسائط بلا نصّ تُرسل وتُربط مرفقاتها بعد فحصها', async () => {
    const { service, repository, media, moderation } = build({ writable: true });

    await service.sendMessage(MENTOR, 'c-1', { body: '  ', attachmentIds: ['a-1', 'a-1', 'a-2'] });

    expect(media.assertAttachable).toHaveBeenCalledWith('mentor-1', 'c-1', ['a-1', 'a-2']);
    expect(moderation.findBanned).not.toHaveBeenCalled();
    expect(repository.createMessage).toHaveBeenCalledWith({
      conversationId: 'c-1',
      senderId: 'mentor-1',
      body: '',
      attachmentIds: ['a-1', 'a-2'],
    });
  });

  it('رسالة فارغة من النص والوسائط تُرفض', async () => {
    const { service, repository } = build({ writable: true });
    await expect(service.sendMessage(MENTOR, 'c-1', { body: ' ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.createMessage).not.toHaveBeenCalled();
  });

  it('مرفق لم يجتز الفحص يمنع الرسالة كلّها', async () => {
    const { service, repository, media, realtime } = build({ writable: true });
    media.assertAttachable.mockRejectedValue(new BadRequestException('لا يطابق'));
    await expect(
      service.sendMessage(MENTOR, 'c-1', { body: 'انظر', attachmentIds: ['a-1'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.createMessage).not.toHaveBeenCalled();
    expect(realtime.emitToUser).not.toHaveBeenCalled();
  });

  it('الرسالة تصل للطرف الآخر بروابط موقّعة ولا تحمل مفتاح التخزين', async () => {
    const { service, repository, realtime } = build({ writable: true });
    repository.createMessage.mockResolvedValue({
      id: 'm-3',
      attachments: [{ id: 'a-1', kind: 'IMAGE', storageKey: 'chat-media/c-1/x.jpg' }],
    });

    const sent = await service.sendMessage(MENTOR, 'c-1', { body: '', attachmentIds: ['a-1'] });

    expect(JSON.stringify(sent)).not.toContain('chat-media/');
    expect(sent.attachments[0]).toMatchObject({ id: 'a-1', url: 'signed', downloadUrl: 'signed-dl' });
    const payload = realtime.emitToUser.mock.calls[0]![2];
    expect(JSON.stringify(payload)).not.toContain('storageKey');
  });

  it('تذكرة الرفع تخضع لشروط الكتابة نفسها', async () => {
    const closed = build({ writable: false });
    await expect(
      closed.service.requestUpload(MENTOR, 'c-1', { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 10 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(closed.media.createUpload).not.toHaveBeenCalled();

    const outsider = build({ writable: true });
    await expect(
      outsider.service.requestUpload({ id: 'x', role: 'STUDENT' } as never, 'c-1', {
        fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 10,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const open = build({ writable: true });
    await open.service.requestUpload(MENTOR, 'c-1', { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 10 });
    expect(open.media.createUpload).toHaveBeenCalledWith('mentor-1', 'c-1', expect.objectContaining({ fileSize: 10 }));
  });
});