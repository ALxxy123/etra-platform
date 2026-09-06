import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { LessonVideosService } from './lesson-videos.service';

const ADMIN = {
  id: 'admin-1',
  role: 'ADMIN',
  email: 'admin@etra.sa',
  fullName: 'مدير',
} as never;
const MENTOR = {
  id: 'mentor-1',
  role: 'MENTOR',
  email: 'mentor@etra.sa',
  fullName: 'مرشد',
} as never;

const DTO = { lessonId: 'lesson-1', fileName: 'درس.mp4', sizeBytes: 1024 };

function pendingUpload(overrides: Record<string, unknown> = {}) {
  return {
    id: 'up-1',
    lessonId: 'lesson-1',
    uploadedById: 'mentor-1',
    bunnyVideoId: 'video-1',
    status: 'PENDING',
    createdAt: new Date('2026-01-01'),
    durationSeconds: 0,
    sizeMb: null,
    ...overrides,
  };
}

function makeService(overrides: Record<string, unknown> = {}) {
  const prisma = {
    lesson: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'lesson-1',
        bunnyVideoId: null,
        module: { courseId: 'course-1' },
      }),
      update: vi.fn().mockResolvedValue({}),
    },
    lessonVideoUpload: {
      count: vi.fn().mockResolvedValue(0),
      create: vi
        .fn()
        .mockImplementation(({ data }: { data: object }) => ({
          id: 'up-1',
          ...data,
        })),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    ...overrides,
  };
  const video = {
    getPlaybackUrl: vi.fn((id: string) => `https://example.test/${id}`),
    createTusUpload: vi.fn().mockResolvedValue({
      videoId: 'video-1',
      libraryId: 'library-1',
      endpoint: 'https://video.bunnycdn.com/tusupload',
      signature: 'sig',
      expirationTime: 1,
    }),
    getVideo: vi
      .fn()
      .mockResolvedValue({ sizeBytes: 1024, durationSeconds: 60, encoded: true }),
    deleteVideo: vi.fn().mockResolvedValue(undefined),
    isConfigured: true,
  };
  const settings = {
    get: vi.fn(async (key: string) => (key === 'video.maxUploadMb' ? 2048 : 10)),
  };
  const access = { ensureCanManageCourse: vi.fn().mockResolvedValue({}) };
  const notifications = {
    create: vi.fn().mockResolvedValue({}),
    notifyAdmins: vi.fn().mockResolvedValue(undefined),
  };
  const service = new LessonVideosService(
    prisma as never,
    video as never,
    settings as never,
    access as never,
    notifications as never,
  );
  return { service, prisma, video, settings, access, notifications };
}

describe('LessonVideosService.availability', () => {
  it('يخبر الواجهة أن الميزة مفعَّلة وكم بقي من السقف', async () => {
    const { service } = makeService({
      lessonVideoUpload: {
        count: vi.fn().mockResolvedValue(3),
        create: vi.fn(),
      },
    });

    await expect(service.availability(MENTOR)).resolves.toEqual({
      enabled: true,
      maxUploadMb: 2048,
      quota: 10,
      used: 3,
    });
  });

  it('يعلن التعطيل حين لا مزوّد مهيّأ بدل أن يترك الواجهة تكتشفه بخطأ خادم', async () => {
    const { service, video } = makeService();
    Object.defineProperty(video, 'isConfigured', { value: false });

    await expect(service.availability(MENTOR)).resolves.toMatchObject({
      enabled: false,
    });
  });

  it('يرفض الرفع بـ503 لا بخطأ خادم حين لا مزوّد مهيّأ', async () => {
    const { service, video } = makeService();
    Object.defineProperty(video, 'isConfigured', { value: false });

    await expect(service.requestUpload(MENTOR, DTO)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});

describe('LessonVideosService.requestUpload', () => {
  it('يعيد تذكرة TUS ويقيّد الرفعة PENDING', async () => {
    const { service, prisma } = makeService();

    const result = await service.requestUpload(MENTOR, DTO);

    expect(result).toMatchObject({ videoId: 'video-1', signature: 'sig' });
    expect(prisma.lessonVideoUpload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lessonId: 'lesson-1',
          uploadedById: 'mentor-1',
          bunnyVideoId: 'video-1',
          status: 'PENDING',
        }),
      }),
    );
  });

  it('يرفض ملفاً يتجاوز الحدّ قبل أن يُنشئ شيئاً في Bunny', async () => {
    const { service, video } = makeService();

    await expect(
      service.requestUpload(MENTOR, { ...DTO, sizeBytes: 3_000 * 1024 * 1024 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(video.createTusUpload).not.toHaveBeenCalled();
  });

  it('يرفض حين ينفد سقف المرشد', async () => {
    const { service, video } = makeService({
      lessonVideoUpload: {
        count: vi.fn().mockResolvedValue(10),
        create: vi.fn(),
      },
    });

    await expect(service.requestUpload(MENTOR, DTO)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(video.createTusUpload).not.toHaveBeenCalled();
  });

  it('لا يحسب السقف على الأدمن — هو المُراجِع', async () => {
    const { service, prisma } = makeService({
      lessonVideoUpload: {
        count: vi.fn().mockResolvedValue(99),
        create: vi
          .fn()
          .mockImplementation(({ data }: { data: object }) => ({
            id: 'up-1',
            ...data,
          })),
      },
    });

    await expect(service.requestUpload(ADMIN, DTO)).resolves.toBeTruthy();
    expect(prisma.lessonVideoUpload.count).not.toHaveBeenCalled();
  });

  it('يرفض من لا يملك إدارة الدورة قبل أي نداء لـBunny', async () => {
    const { service, access, video } = makeService();
    access.ensureCanManageCourse.mockRejectedValue(new ForbiddenException());

    await expect(service.requestUpload(MENTOR, DTO)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(video.createTusUpload).not.toHaveBeenCalled();
  });
});

describe('LessonVideosService.completeUpload', () => {
  it('يسجّل الحجم والمدة من المزوّد لا من العميل', async () => {
    const update = vi.fn().mockResolvedValue({});
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        update,
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.getVideo = vi
      .fn()
      .mockResolvedValue({ sizeBytes: 5_000_000, durationSeconds: 90, encoded: true });

    await service.completeUpload(MENTOR, 'up-1');

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sizeMb: 5, durationSeconds: 90 }),
      }),
    );
  });

  it('يرفض ملفاً تجاوز الحدّ فعلاً ويحذفه من المزوّد', async () => {
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        update: vi.fn().mockResolvedValue({}),
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.getVideo = vi.fn().mockResolvedValue({
      sizeBytes: 3_000 * 1024 * 1024,
      durationSeconds: 10,
      encoded: true,
    });

    await expect(service.completeUpload(MENTOR, 'up-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
  });

  it('لا يسمح لمرشدٍ بإكمال رفعة غيره', async () => {
    const { service } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(null),
        update: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(service.completeUpload(MENTOR, 'up-9')).rejects.toBeTruthy();
  });

  it('يعتمد رفعة الأدمن ذاتياً — هو المُراجِع فلا طابور ينتظر فيه نفسه', async () => {
    const { service, prisma } = makeService({
      lessonVideoUpload: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(pendingUpload({ uploadedById: 'admin-1' }))
          .mockResolvedValueOnce(pendingUpload({ uploadedById: 'admin-1', sizeMb: 1 }))
          .mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ status: 'APPROVED' }),
        updateMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await service.completeUpload(ADMIN, 'up-1');

    expect(prisma.lesson.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ bunnyVideoId: 'video-1' }),
      }),
    );
  });
});

describe('LessonVideosService.cancelUpload', () => {
  it('يحذف المقطع من المزوّد ويمسح الرفعة فيتحرّر مقعد السقف', async () => {
    const del = vi.fn().mockResolvedValue({});
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        delete: del,
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await service.cancelUpload(MENTOR, 'up-1');

    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
    expect(del).toHaveBeenCalledWith({ where: { id: 'up-1' } });
  });
});

describe('LessonVideosService.approve', () => {
  it('يكتب المقطع في الدرس ويحذف المعتمد السابق من المزوّد', async () => {
    const lessonUpdate = vi.fn().mockResolvedValue({});
    const uploadUpdateMany = vi.fn().mockResolvedValue({});
    const { service, video } = makeService({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          bunnyVideoId: 'old-video',
          module: { courseId: 'course-1' },
        }),
        update: lessonUpdate,
      },
      lessonVideoUpload: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(pendingUpload({ sizeMb: 1, durationSeconds: 90 }))
          .mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ id: 'up-1', status: 'APPROVED' }),
        updateMany: uploadUpdateMany,
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await service.approve(ADMIN, 'up-1');

    expect(lessonUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          bunnyVideoId: 'video-1',
          durationSeconds: 90,
        }),
      }),
    );
    // المعتمد السابق لا يبقى مدفوعاً في المكتبة
    expect(video.deleteVideo).toHaveBeenCalledWith('old-video');
    expect(uploadUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REPLACED' }),
      }),
    );
  });

  it('يرفض اعتماد رفعة أقدم من المقطع المعتمد حالياً — لا يدهسه', async () => {
    const lessonUpdate = vi.fn();
    const { service } = makeService({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          bunnyVideoId: 'newer-video',
          module: { courseId: 'course-1' },
        }),
        update: lessonUpdate,
      },
      lessonVideoUpload: {
        // النداء الأول: الرفعة المطلوب اعتمادها. الثاني: المعتمد الحالي.
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(
            pendingUpload({ sizeMb: 1, createdAt: new Date('2026-01-01') }),
          )
          .mockResolvedValueOnce({
            id: 'up-0',
            bunnyVideoId: 'newer-video',
            createdAt: new Date('2026-02-01'),
          }),
        update: vi.fn(),
        updateMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(service.approve(ADMIN, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(lessonUpdate).not.toHaveBeenCalled();
  });
});

describe('LessonVideosService.reject', () => {
  it('يحذف الملف فوراً ويحفظ السبب ويُخطر المرشد', async () => {
    const update = vi.fn().mockResolvedValue({ id: 'up-1' });
    const { service, video, notifications } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        update,
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await service.reject(ADMIN, 'up-1', 'جودة الصوت غير مقبولة');

    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          reviewNote: 'جودة الصوت غير مقبولة',
          purgedAt: expect.any(Date),
        }),
      }),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'mentor-1' }),
    );
  });

  it('يقيّد الرفض ويترك purgedAt فارغاً حين يفشل الحذف — الفشل يبقى مرئياً', async () => {
    const update = vi.fn().mockResolvedValue({ id: 'up-1' });
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        update,
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.deleteVideo = vi.fn().mockRejectedValue(new Error('bunny down'));

    await service.reject(ADMIN, 'up-1', 'سبب كافٍ');

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED', purgedAt: null }),
      }),
    );
  });
});

describe('LessonVideosService.purgeLessonVideos', () => {
  it('يحذف كل مقاطع الدرس من المزوّد ويؤشّر عليها', async () => {
    const update = vi.fn().mockResolvedValue({});
    const { service, video } = makeService({
      lessonVideoUpload: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: 'up-1', bunnyVideoId: 'video-1' }]),
        update,
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await service.purgeLessonVideos('lesson-1');

    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ purgedAt: expect.any(Date) }),
      }),
    );
  });
});
