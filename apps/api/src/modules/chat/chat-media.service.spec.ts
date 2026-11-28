import { BadRequestException, HttpException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT_IMAGE_MAX_BYTES, CHAT_VIDEO_MAX_BYTES } from '@etra/validators';
import { buildChatMediaKey, ChatMediaService, cleanFileName } from './chat-media.service';
import { contentDisposition } from '../storage/providers/r2.storage';

function build() {
  const prisma = {
    chatAttachment: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({ id: 'a-1' }),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
  const files = {
    getUploadUrl: vi.fn().mockResolvedValue('https://r2/upload'),
    getObjectMetadata: vi.fn(),
    deleteObject: vi.fn().mockResolvedValue(undefined),
    getSignedReadUrl: vi.fn(async (key: string, options: { signingDate?: Date; disposition?: { type: string } }) =>
      `https://r2/${key}?d=${options.disposition?.type ?? 'inline'}&t=${options.signingDate?.getTime()}`,
    ),
  };
  const service = new ChatMediaService(prisma as never, files as never);
  return { service, prisma, files };
}

const ROW = {
  id: 'a-1',
  conversationId: 'c-1',
  uploaderId: 'u-1',
  messageId: null,
  kind: 'IMAGE' as const,
  storageKey: 'chat-media/c-1/2026-11-28/x.jpg',
  contentType: 'image/jpeg',
  size: 1000,
  fileName: 'صورة.jpg',
  width: 800,
  height: 600,
  durationMs: null,
};

afterEach(() => {
  vi.useRealTimers();
});

describe('ChatMediaService.createUpload', () => {
  it('يقبل الصورة والمقطع ويوقّع الرفع بالنوع الموحّد والحجم المعلَن', async () => {
    const { service, files, prisma } = build();
    const ticket = await service.createUpload('u-1', 'c-1', {
      fileName: 'clip.mov',
      contentType: 'video/quicktime',
      fileSize: 5_000,
      durationMs: 12_000,
    });
    expect(ticket).toMatchObject({ attachmentId: 'a-1', kind: 'VIDEO', contentType: 'video/quicktime' });
    const [key, type, size] = files.getUploadUrl.mock.calls[0]!;
    expect(key).toMatch(/^chat-media\/c-1\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.mov$/);
    expect(type).toBe('video/quicktime');
    expect(size).toBe(5_000);
    expect(prisma.chatAttachment.create.mock.calls[0]![0].data).toMatchObject({ kind: 'VIDEO', durationMs: 12_000 });
  });

  it('يوحّد الأسماء البديلة للنوع', async () => {
    const { service, files } = build();
    await service.createUpload('u-1', 'c-1', { fileName: 'a.jpg', contentType: 'image/JPG; q=1', fileSize: 10 });
    expect(files.getUploadUrl.mock.calls[0]![1]).toBe('image/jpeg');
  });

  it.each(['image/svg+xml', 'text/html', 'application/pdf', 'image/heic', 'video/x-matroska'])(
    'يرفض النوع %s',
    async (contentType) => {
      const { service, files } = build();
      await expect(
        service.createUpload('u-1', 'c-1', { fileName: 'x', contentType, fileSize: 10 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(files.getUploadUrl).not.toHaveBeenCalled();
    },
  );

  it('يطبّق حدّ الحجم لكل نوع', async () => {
    const { service } = build();
    await expect(
      service.createUpload('u-1', 'c-1', { fileName: 'a.png', contentType: 'image/png', fileSize: CHAT_IMAGE_MAX_BYTES + 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createUpload('u-1', 'c-1', { fileName: 'a.mp4', contentType: 'video/mp4', fileSize: CHAT_VIDEO_MAX_BYTES + 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('يوقف سيل التذاكر من مستخدم واحد', async () => {
    const { service, prisma, files } = build();
    prisma.chatAttachment.count.mockResolvedValue(1_000);
    await expect(
      service.createUpload('u-1', 'c-1', { fileName: 'a.png', contentType: 'image/png', fileSize: 10 }),
    ).rejects.toBeInstanceOf(HttpException);
    expect(files.getUploadUrl).not.toHaveBeenCalled();
  });
});

describe('ChatMediaService.assertAttachable', () => {
  it('يمرّ حين يطابق الملف الواصل ما وُعد به', async () => {
    const { service, prisma, files } = build();
    prisma.chatAttachment.findMany.mockResolvedValue([ROW]);
    files.getObjectMetadata.mockResolvedValue({ contentLength: 1000, contentType: 'image/jpeg' });
    await expect(service.assertAttachable('u-1', 'c-1', ['a-1'])).resolves.toBeUndefined();
    expect(prisma.chatAttachment.findMany.mock.calls[0]![0].where).toMatchObject({
      conversationId: 'c-1',
      uploaderId: 'u-1',
      messageId: null,
    });
  });

  it('مرفق لغيره أو لمحادثة أخرى أو أُرسل قبلاً يُرفض', async () => {
    const { service, prisma } = build();
    prisma.chatAttachment.findMany.mockResolvedValue([]);
    await expect(service.assertAttachable('u-1', 'c-1', ['a-1'])).rejects.toBeInstanceOf(BadRequestException);
  });

  it('ملف بحجم أو نوع مخالف يُحذف من التخزين ويُرفض', async () => {
    const { service, prisma, files } = build();
    prisma.chatAttachment.findMany.mockResolvedValue([ROW]);
    files.getObjectMetadata.mockResolvedValue({ contentLength: 1000, contentType: 'text/html' });
    await expect(service.assertAttachable('u-1', 'c-1', ['a-1'])).rejects.toBeInstanceOf(BadRequestException);
    expect(files.deleteObject).toHaveBeenCalledWith(ROW.storageKey);
    expect(prisma.chatAttachment.deleteMany).toHaveBeenCalled();
  });

  it('رفعٌ لم يكتمل بعد لا يُحذف — قد يكون جارياً', async () => {
    const { service, prisma, files } = build();
    prisma.chatAttachment.findMany.mockResolvedValue([ROW]);
    files.getObjectMetadata.mockRejectedValue(new Error('NotFound'));
    await expect(service.assertAttachable('u-1', 'c-1', ['a-1'])).rejects.toThrow('لم يكتمل رفع');
    expect(files.deleteObject).not.toHaveBeenCalled();
  });
});

describe('ChatMediaService.present', () => {
  it('يعطي رابطي عرض وتنزيل موقّعين ولا يكشف مفتاح التخزين في الحقول', async () => {
    const { service } = build();
    const [view] = await service.present([ROW]);
    expect(view).not.toHaveProperty('storageKey');
    expect(view!.url).toContain('d=inline');
    expect(view!.downloadUrl).toContain('d=attachment');
  });

  it('الرابط ثابت داخل نافذة التوقيع فلا يُعاد تنزيل الصورة مع كل تحديث', async () => {
    const { service } = build();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T07:05:00Z'));
    const [first] = await service.present([ROW]);
    vi.setSystemTime(new Date('2026-11-28T11:55:00Z'));
    const [second] = await service.present([ROW]);
    expect(second!.url).toBe(first!.url);
    vi.setSystemTime(new Date('2026-11-28T12:01:00Z'));
    const [third] = await service.present([ROW]);
    expect(third!.url).not.toBe(first!.url);
  });
});

describe('ChatMediaService.sweepOrphans', () => {
  it('يحذف الرفع المتروك وحده (بلا رسالة)', async () => {
    const { service, prisma, files } = build();
    prisma.chatAttachment.findMany.mockResolvedValue([ROW]);
    await service.sweepOrphans();
    expect(prisma.chatAttachment.findMany.mock.calls[0]![0].where).toMatchObject({ messageId: null });
    expect(files.deleteObject).toHaveBeenCalledWith(ROW.storageKey);
    expect(prisma.chatAttachment.deleteMany.mock.calls[0]![0].where).toMatchObject({ messageId: null });
  });
});

describe('مساعدات الأسماء', () => {
  it('المفتاح لا يحمل شيئاً من اسم الملف', () => {
    expect(buildChatMediaKey('c-1', 'image/png')).toMatch(/^chat-media\/c-1\/[\d-]+\/[0-9a-f-]{36}\.png$/);
  });

  it('اسم العرض بلا مسارات ولا محارف تحكّم', () => {
    expect(cleanFileName('../../etc/\u0007passwd.jpg')).toBe('passwd.jpg');
    expect(cleanFileName('')).toBe('ملف');
  });

  it('ترويسة التنزيل تحفظ الاسم العربي وتحمي الترويسة من الحقن', () => {
    const header = contentDisposition('attachment', 'صورة "المشروع";.jpg');
    expect(header).toMatch(/^attachment; filename="[^"]+"; filename\*=UTF-8''/);
    expect(header).not.toMatch(/filename="[^"]*["\\;][^"]*"/);
    expect(decodeURIComponent(header.split("UTF-8''")[1]!)).toBe('صورة "المشروع";.jpg');
  });
});
