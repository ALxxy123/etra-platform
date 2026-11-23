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

type MockModel = Record<string, ReturnType<typeof vi.fn>>;
type MockPrisma = {
  lesson: MockModel;
  lessonVideoUpload: MockModel;
  $transaction: ReturnType<typeof vi.fn>;
  $queryRaw: ReturnType<typeof vi.fn>;
  videoUploadIntent: MockModel;
};

function makeService(overrides: Record<string, unknown> = {}) {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    videoUploadIntent: {
      create: vi.fn().mockResolvedValue({ id: 'intent-1' }),
      delete: vi.fn().mockResolvedValue({}),
    },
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
      create: vi.fn().mockImplementation(({ data }: { data: object }) => ({
        id: 'up-1',
        ...data,
      })),
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      delete: vi.fn().mockResolvedValue({}),
    },
    ...overrides,
  } as unknown as MockPrisma;
  // كل معاملات هذه الخدمة تُنفَّذ بدالة — والمحاكاة تمرّرها نفس الكائن.
  prisma.$transaction = vi.fn(async (work: (tx: unknown) => unknown) =>
    work(prisma),
  );
  /*
   * `updateMany` صار حاجز التزامن: الخدمة تقرأ `count` منه. المحاكيات التي لا
   * تعنى به تُملأ بـ«فزتُ بالسجل» حتى لا يسقط اختبارٌ على تفصيلٍ لا يقيسه.
   */
  const uploads = prisma.lessonVideoUpload;
  uploads.updateMany ??= vi.fn().mockResolvedValue({ count: 1 });
  uploads.findUnique ??= vi.fn().mockResolvedValue({});
  uploads.findMany ??= vi.fn().mockResolvedValue([]);
  const video = {
    getPlaybackUrl: vi.fn((id: string) => `https://example.test/${id}`),
    createTusUpload: vi.fn().mockResolvedValue({
      videoId: 'video-1',
      libraryId: 'library-1',
      endpoint: 'https://video.bunnycdn.com/tusupload',
      signature: 'sig',
      expirationTime: 1,
    }),
    getVideo: vi.fn().mockResolvedValue({
      sizeBytes: 1024,
      durationSeconds: 60,
      encoded: true,
    }),
    deleteVideo: vi.fn().mockResolvedValue(undefined),
    isConfigured: true,
  };
  const settings = {
    get: vi.fn(async (key: string) =>
      key === 'video.maxUploadMb' ? 2048 : 10,
    ),
  };
  const access = { ensureCanManageCourse: vi.fn().mockResolvedValue({}) };
  const notifications = {
    create: vi.fn().mockResolvedValue({}),
    notifyAdmins: vi.fn().mockResolvedValue(undefined),
  };
  // رفعات CranL لها اختباراتها (`cranl-uploads.service.spec.ts`)؛ هنا مسار Bunny.
  const cranl = {
    isConfigured: false,
    purge: vi.fn().mockResolvedValue(true),
    cleanup: vi.fn().mockResolvedValue(undefined),
  };
  const playback = { reviewSession: vi.fn() };
  const service = new LessonVideosService(
    prisma as never,
    video as never,
    settings as never,
    access as never,
    notifications as never,
    cranl as never,
    playback as never,
  );
  return { service, prisma, video, settings, access, notifications, cranl, playback };
}

describe('LessonVideosService.availability', () => {
  it('يخبر الواجهة أن الميزة مفعَّلة وكم بقي من السقف', async () => {
    const { service } = makeService({
      lessonVideoUpload: {
        count: vi.fn().mockResolvedValue(3),
        create: vi.fn(),
      },
    });

    // بلا VIDEO_STORAGE_PROVIDER يبقى المزوّد Bunny — سلوك ما قبل 1.57.0 كما هو.
    await expect(service.availability(MENTOR)).resolves.toEqual({
      enabled: true,
      provider: 'BUNNY',
      processingMode: null,
      maxOpenUploads: null,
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
        create: vi.fn().mockImplementation(({ data }: { data: object }) => ({
          id: 'up-1',
          ...data,
        })),
      },
    });

    await expect(service.requestUpload(ADMIN, DTO)).resolves.toBeTruthy();
    expect(prisma.lessonVideoUpload.count).not.toHaveBeenCalled();
  });

  it('يحسم السقف عند الإدراج داخل معاملة معزولة — لا بين نداءين', async () => {
    const { service, prisma } = makeService();

    await service.requestUpload(MENTOR, DTO);

    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable',
    });
  });

  it('السقف الذي ينفد أثناء الطلب يحذف الكائن الذي أُنشئ في Bunny', async () => {
    const { service, video } = makeService({
      lessonVideoUpload: {
        // الفحص المبكّر يمرّ، ثم يمتلئ السقف قبل الإدراج الذرّي.
        count: vi.fn().mockResolvedValueOnce(9).mockResolvedValue(10),
        create: vi.fn(),
        findFirst: vi.fn(),
      },
    });

    await expect(service.requestUpload(MENTOR, DTO)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
  });

  it('يترجم إجهاض العزل P2034 إلى تعارض مفهوم لا خطأ خادم', async () => {
    const { service, prisma, video } = makeService();
    prisma.$transaction = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error('write conflict'), { code: 'P2034' }),
      );

    await expect(service.requestUpload(MENTOR, DTO)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
  });

  it('رفض المزوّد (مفتاح مرفوض) يصل 503 مفهومة لا خطأ خادم', async () => {
    const { service, video, prisma } = makeService();
    video.createTusUpload.mockRejectedValue(new Error('فشل تهيئة رفع الفيديو'));

    await expect(service.requestUpload(MENTOR, DTO)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(prisma.lessonVideoUpload.create).not.toHaveBeenCalled();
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
    const update = vi.fn().mockResolvedValue({ count: 1 });
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        updateMany: update,
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.getVideo = vi.fn().mockResolvedValue({
      sizeBytes: 5_000_000,
      durationSeconds: 90,
      encoded: true,
    });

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

  it('يرفض إعلان اكتمالٍ لملفٍ لم يصل المزوّد — لا يدخل الطابور سجلٌّ فارغ', async () => {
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
      .mockResolvedValue({ sizeBytes: 0, durationSeconds: 0, encoded: false });

    await expect(service.completeUpload(MENTOR, 'up-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('لا يعتمد رفعة الأدمن ذاتياً قبل انتهاء الترميز — المقطع لا يُشغَّل بعد', async () => {
    const { service, prisma, video, notifications } = makeService({
      lessonVideoUpload: {
        findFirst: vi
          .fn()
          .mockResolvedValue(pendingUpload({ uploadedById: 'admin-1' })),
        update: vi.fn().mockResolvedValue({}),
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.getVideo = vi.fn().mockResolvedValue({
      sizeBytes: 5_000_000,
      durationSeconds: 0,
      encoded: false,
    });

    await service.completeUpload(ADMIN, 'up-1');

    expect(prisma.lesson.update).not.toHaveBeenCalled();
    expect(notifications.notifyAdmins).toHaveBeenCalled();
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
          .mockResolvedValueOnce(
            pendingUpload({ uploadedById: 'admin-1', sizeMb: 1 }),
          )
          .mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ status: 'APPROVED' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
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

  it('لا يمحو السجل حين يفشل الحذف — الفيديو المدفوع يبقى متتبَّعاً', async () => {
    const del = vi.fn().mockResolvedValue({});
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        delete: del,
        updateMany,
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.deleteVideo = vi.fn().mockRejectedValue(new Error('bunny down'));

    await expect(service.cancelUpload(MENTOR, 'up-1')).resolves.toMatchObject({
      purged: false,
    });

    expect(del).not.toHaveBeenCalled();
    // المقعد يتحرّر رغم ذلك: الحالة لم تعد PENDING فلا تُحسب على السقف.
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'up-1', status: 'PENDING' },
        data: expect.objectContaining({ status: 'REJECTED' }),
      }),
    );
  });

  it('يُجهض الإلغاء إذا سبقته مراجعة — لا يمحو قراراً محفوظاً', async () => {
    const del = vi.fn();
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        delete: del,
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(service.cancelUpload(MENTOR, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(video.deleteVideo).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
  });
});

describe('LessonVideosService.approve', () => {
  it('يكتب المقطع في الدرس ويحذف المعتمد السابق من المزوّد', async () => {
    const lessonUpdate = vi.fn().mockResolvedValue({});
    const uploadUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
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
          .mockResolvedValueOnce(
            pendingUpload({ sizeMb: 1, durationSeconds: 90 }),
          )
          .mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ id: 'up-1', status: 'APPROVED' }),
        updateMany: uploadUpdateMany,
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    // المدة تُقرأ من المزوّد لحظة الاعتماد: عند الإكمال قد يكون الترميز لم
    // ينتهِ بعد فتعود صفراً.
    video.getVideo = vi.fn().mockResolvedValue({
      sizeBytes: 1024,
      durationSeconds: 90,
      encoded: true,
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
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(service.approve(ADMIN, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(lessonUpdate).not.toHaveBeenCalled();
  });

  it('يرفض اعتماد مقطع لم ينتهِ ترميزه — لا يستبدل عاملاً بمعطّل', async () => {
    const lessonUpdate = vi.fn();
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
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        update: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.getVideo = vi.fn().mockResolvedValue({
      sizeBytes: 5_000_000,
      durationSeconds: 0,
      encoded: false,
    });

    await expect(service.approve(ADMIN, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(lessonUpdate).not.toHaveBeenCalled();
    expect(video.deleteVideo).not.toHaveBeenCalled();
  });

  it('يرفض اعتماد رفعة لم يكتمل رفعها — لا شيء فيها يُراجَع', async () => {
    const lessonUpdate = vi.fn();
    const { service } = makeService({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({ id: 'lesson-1' }),
        update: lessonUpdate,
      },
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: null })),
        update: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(service.approve(ADMIN, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(lessonUpdate).not.toHaveBeenCalled();
  });

  it('يُجهض حين يسبقه رفضٌ متزامن إلى نفس السجل — لا حالتان متعارضتان', async () => {
    const lessonUpdate = vi.fn();
    const { service } = makeService({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          bunnyVideoId: null,
          module: { courseId: 'course-1' },
        }),
        update: lessonUpdate,
      },
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        update: vi.fn(),
        // الرفض المتزامن حسم السجل أولاً، فالحجز يجد صفراً.
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(service.approve(ADMIN, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(lessonUpdate).not.toHaveBeenCalled();
  });

  it('لا يؤشّر purgedAt على المستبدَل حين يفشل حذفه من المزوّد', async () => {
    const uploadUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const { service, video } = makeService({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          bunnyVideoId: 'old-video',
          module: { courseId: 'course-1' },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      lessonVideoUpload: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(pendingUpload({ sizeMb: 1 }))
          .mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([{ id: 'up-0' }]),
        update: vi.fn().mockResolvedValue({ id: 'up-1' }),
        updateMany: uploadUpdateMany,
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    video.deleteVideo = vi.fn().mockRejectedValue(new Error('bunny down'));

    await service.approve(ADMIN, 'up-1');

    expect(uploadUpdateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ purgedAt: expect.any(Date) }),
      }),
    );
  });
});

describe('الرفع نيابةً عن المرشد', () => {
  function approvable(
    uploadedById: string,
    role: string,
    course: Record<string, unknown>,
  ) {
    const userFindMany = vi.fn(
      async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.filter((id) => id.startsWith('mentor')).map((id) => ({ id })),
    );
    const made = makeService({
      user: {
        findUnique: vi.fn().mockResolvedValue({ role }),
        findMany: userFindMany,
      },
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          bunnyVideoId: null,
          module: { courseId: 'course-1' },
        }),
        findUnique: vi.fn().mockResolvedValue({
          title: 'المتغيّرات',
          module: {
            course: { id: 'course-1', title: 'معسكر بايثون', ...course },
          },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      lessonVideoUpload: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(pendingUpload({ uploadedById, sizeMb: 1 }))
          .mockResolvedValue(null),
        update: vi.fn().mockResolvedValue({ id: 'up-1', status: 'APPROVED' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn(),
        create: vi.fn(),
      },
    });
    return { ...made, userFindMany };
  }

  it('يُبلغ مرشد المعسكر حين تُعتمد رفعةٌ رفعها الأدمن عنه', async () => {
    const { service, notifications, userFindMany } = approvable('admin-1', 'ADMIN', {
      mentorId: 'mentor-1',
      createdById: 'admin-1',
    });

    await service.approve(ADMIN, 'up-1');

    // منشئ المعسكر هو الأدمن الرافع نفسه — لا يُسأل عنه.
    expect(userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['mentor-1'] }, role: 'MENTOR' },
      }),
    );
    expect(notifications.create).toHaveBeenCalledTimes(1);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'mentor-1',
        title: 'أضافت الإدارة مقطعاً لدرسك',
        message: expect.stringContaining('نيابةً عنك'),
        dedupeKey: 'lesson-video-on-behalf:up-1:mentor-1',
      }),
    );
  });

  it('لا يرسل «نيابةً عنك» لرفعة المرشد نفسه', async () => {
    const { service, notifications } = approvable('mentor-1', 'MENTOR', {
      mentorId: 'mentor-1',
      createdById: null,
    });

    await service.approve(ADMIN, 'up-1');

    // يصله «اعتُمد مقطع درسك» وحده.
    expect(notifications.create).toHaveBeenCalledTimes(1);
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'mentor-1', title: 'اعتُمد مقطع درسك' }),
    );
  });

  it('فشل الإشعار لا يُسقط اعتماداً حُفظ', async () => {
    const { service, notifications } = approvable('admin-1', 'ADMIN', {
      mentorId: 'mentor-1',
      createdById: null,
    });
    notifications.create.mockRejectedValue(new Error('db down'));

    await expect(service.approve(ADMIN, 'up-1')).resolves.toMatchObject({
      status: 'APPROVED',
    });
  });

  it('يُري المرشد المقطع الحالي ومن رفعه', async () => {
    const { service, access } = makeService({
      lesson: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'lesson-1',
          videoUploadId: 'up-9',
          bunnyVideoId: null,
          module: { courseId: 'course-1' },
        }),
      },
      lessonVideoUpload: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'up-9',
          fileName: 'شرح.mp4',
          provider: 'CRANL',
          reviewedAt: null,
          uploadedById: 'admin-1',
          uploadedBy: { fullName: 'مدير', email: 'admin@etra.sa', role: 'ADMIN' },
        }),
      },
    });

    await expect(service.currentForLesson(MENTOR, 'lesson-1')).resolves.toEqual({
      current: expect.objectContaining({
        uploadId: 'up-9',
        uploadedByName: 'مدير',
        byAdmin: true,
        mine: false,
      }),
    });
    expect(access.ensureCanManageCourse).toHaveBeenCalledWith(MENTOR, 'course-1');
  });

  it('درسٌ بلا مقطع مرفوع يعيد null', async () => {
    const { service } = makeService();
    await expect(service.currentForLesson(MENTOR, 'lesson-1')).resolves.toEqual({
      current: null,
    });
  });

  it('مرشدٌ لا يملك المعسكر لا يقرأ مقطع درسه', async () => {
    const { service, access } = makeService();
    access.ensureCanManageCourse.mockRejectedValue(new ForbiddenException());
    await expect(service.currentForLesson(MENTOR, 'lesson-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('LessonVideosService.reject', () => {
  it('يحذف الملف فوراً ويحفظ السبب ويُخطر المرشد', async () => {
    const update = vi.fn().mockResolvedValue({ id: 'up-1' });
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const { service, video, notifications } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        update,
        updateMany,
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await service.reject(ADMIN, 'up-1', 'جودة الصوت غير مقبولة');

    expect(video.deleteVideo).toHaveBeenCalledWith('video-1');
    // القرار يُحسم بشرطٍ على PENDING **قبل** لمس الملف.
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'up-1', status: 'PENDING' },
        data: expect.objectContaining({
          status: 'REJECTED',
          reviewNote: 'جودة الصوت غير مقبولة',
        }),
      }),
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ purgedAt: expect.any(Date) }),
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
        data: expect.objectContaining({ purgedAt: null }),
      }),
    );
  });

  it('لا يحذف الملف إذا سبقه اعتمادٌ متزامن إلى السجل', async () => {
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn(),
        create: vi.fn(),
      },
    });

    await expect(
      service.reject(ADMIN, 'up-1', 'سبب كافٍ'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(video.deleteVideo).not.toHaveBeenCalled();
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

describe('video failure boundaries', () => {
  it('never deletes a video if an oversized completion lost to approval', async () => {
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    });
    video.getVideo.mockResolvedValue({
      sizeBytes: 3 * 1024 ** 3,
      durationSeconds: 60,
      encoded: true,
    });
    await expect(service.completeUpload(MENTOR, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(video.deleteVideo).not.toHaveBeenCalled();
  });

  it('rechecks the actual size at approval', async () => {
    const { service, prisma, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload({ sizeMb: 1 })),
      },
    });
    video.getVideo.mockResolvedValue({
      sizeBytes: 3 * 1024 ** 3,
      durationSeconds: 60,
      encoded: true,
    });
    await expect(service.approve(ADMIN, 'up-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
