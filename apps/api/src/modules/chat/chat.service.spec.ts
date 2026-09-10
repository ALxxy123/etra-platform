import { ForbiddenException } from '@nestjs/common';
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
  const service = new ChatService(
    repository as never,
    access as never,
    realtime as never,
    moderation as never,
  );
  return { service, repository, access, realtime };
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

    await expect(service.listMessages(MENTOR, 'c-1')).resolves.toEqual([{ id: 'm-1' }]);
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
      { id: 'm-2' },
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
