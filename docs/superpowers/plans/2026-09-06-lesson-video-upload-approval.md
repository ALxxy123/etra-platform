# رفع مقاطع الدروس عبر المنصة بموافقة الأدمن — خطة التنفيذ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** يرفع المرشد مقطع درسٍ عبر المنصة حين يتعذّر يوتيوب، فلا يظهر للطلاب حتى يعتمده الأدمن.

**Architecture:** سجلّ مستقل `LessonVideoUpload` لكل رفعة، و`Lesson.bunnyVideoId` لا يحمل إلا المقطع المعتمد — فالمقطع غير المعتمد غير موجود في الدرس أصلاً، ولا يحتاج بوابةَ عرضٍ إضافية. الملف يرفعه المتصفح مباشرة إلى Bunny عبر TUS بتوقيع من خادمنا، فلا يمرّ الملف بنا ولا يخرج مفتاح Bunny.

**Tech Stack:** NestJS 11 + Prisma 7 + PostgreSQL، zod عبر `nestjs-zod`، Vitest + Supertest، React 19 + React Router في `apps/web/prototype`، `tus-js-client` في المتصفح، Bunny Stream.

**Spec:** `docs/superpowers/specs/2026-09-06-lesson-video-upload-approval-design.md`

## Global Constraints

- **العربية لغة الرسائل والتعليقات**: كل رسائل الأخطاء المواجهة للمستخدم وكل تعليقات الكود بالعربية، كما في كل ملفات المشروع.
- **`Lesson.bunnyVideoId` = المقطع المعتمد وحده.** لا يُكتب إلا من `approve`.
- **مفتاح Bunny لا يغادر الخادم إطلاقاً.** ما يصل المتصفح: `signature` و`expirationTime` و`videoId` و`libraryId` فقط.
- **توقيع TUS** (مؤكَّد من توثيق Bunny): `sha256(libraryId + apiKey + expirationTime + videoId)`، ونقطة الرفع `https://video.bunnycdn.com/tusupload`، والترويسات `AuthorizationSignature` و`AuthorizationExpire` و`VideoId` و`LibraryId`.
- **تشغيل الاختبارات من جذر المستودع**: `npx vitest run <path>` (لا من `apps/api`).
- **اختبارات e2e** تحتاج `TEST_DATABASE_URL`؛ بدونه تُتخطّى تلقائياً (`hasTestDatabase` في `apps/api/test/e2e-setup.ts`).
- **الدفع على `main` مباشرة** بلا فروع، والتزام (commit) بعد كل مهمة.
- الرسائل بصيغة `feat:` / `test:` / `fix:` وتنتهي بسطر:
  `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`

---

### Task 1: المخطط ومفتاحا الإعدادات

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (نموذج جديد + علاقتان على `Lesson` و`User`)
- Create: `apps/api/prisma/migrations/<timestamp>_lesson_video_uploads/migration.sql`
- Modify: `apps/api/src/modules/settings/settings.catalog.ts:100`
- Test: `apps/api/src/modules/settings/settings.catalog.spec.ts` (أنشئه إن لم يوجد)

**Interfaces:**
- Consumes: لا شيء — هذه أول مهمة.
- Produces: نموذج Prisma `LessonVideoUpload` بالحقول المذكورة أدناه، ونوع `LessonVideoStatus`، ومفتاحا الإعدادات `video.maxUploadMb` و`video.mentorQuota` بنوعيهما `number`.

- [ ] **Step 1: اكتب الاختبار الفاشل لمفتاحَي الإعدادات**

```ts
// apps/api/src/modules/settings/settings.catalog.spec.ts
import { describe, expect, it } from 'vitest';
import { SETTINGS_CATALOG } from './settings.catalog';

describe('ضوابط رفع الفيديو في كتالوج الإعدادات', () => {
  it('حدّ الحجم وسقف المرشد موجودان بقيم افتراضية معقولة', () => {
    expect(SETTINGS_CATALOG['video.maxUploadMb'].default).toBe(2048);
    expect(SETTINGS_CATALOG['video.mentorQuota'].default).toBe(10);
  });

  it('لا يقرؤهما المتصفّح — ضوابط تشغيلية لا أرقام عرض', () => {
    expect(SETTINGS_CATALOG['video.maxUploadMb'].publicRead).toBe(false);
    expect(SETTINGS_CATALOG['video.mentorQuota'].publicRead).toBe(false);
  });
});
```

- [ ] **Step 2: شغّله وتأكّد أنه يفشل**

Run: `npx vitest run apps/api/src/modules/settings/settings.catalog.spec.ts`
Expected: FAIL — المفتاحان غير موجودين في الكتالوج.

- [ ] **Step 3: أضف المفتاحين إلى الكتالوج**

في `settings.catalog.ts` قبل `} as const;` مباشرة:

```ts
  // ضوابط الرفع عبر المنصة. هنا لا في متغيّر بيئة: الرقم قرار تشغيلي يتغيّر
  // بحسب فاتورة Bunny لا بنشر جديد. بالميغابايت لا بالبايت — الأدمن يكتبه
  // بيده في اللوحة، و«2048» أقرأ من «2147483648».
  'video.maxUploadMb': {
    schema: z.number().int().min(1).max(20_000),
    default: 2048,
    group: 'video',
    publicRead: false,
    label: 'أكبر حجم لمقطع يُرفع عبر المنصة (ميغابايت)',
  },
  // سقف المقاطع الحيّة (قيد المراجعة + معتمدة) لكل مرشد. الرفع عبر المنصة
  // استثناءٌ حين يتعذّر يوتيوب، والسقف هو ما يمنع تحوّله إلى عادة تُراكم
  // فاتورة التخزين والحزمة.
  'video.mentorQuota': {
    schema: z.number().int().min(0).max(1000),
    default: 10,
    group: 'video',
    publicRead: false,
    label: 'أقصى عدد مقاطع مرفوعة لكل مرشد',
  },
```

- [ ] **Step 4: شغّل الاختبار وتأكّد أنه ينجح**

Run: `npx vitest run apps/api/src/modules/settings/settings.catalog.spec.ts`
Expected: PASS

- [ ] **Step 5: أضف النموذج إلى `schema.prisma`**

بعد نموذج `LessonResource` (ينتهي عند السطر ~610):

```prisma
enum LessonVideoStatus {
  PENDING
  APPROVED
  REJECTED
  REPLACED
}

/// طلب رفع مقطع درس عبر المنصة — يبتّ فيه الأدمن.
///
/// سجلّ مستقل لكل رفعة، لا حقل حالة على `Lesson`: لو كانت الحالة على الدرس
/// لأسقط رفعُ نسخةٍ أحدث درساً منشوراً عن طلاب دافعين حتى تُراجَع. هنا يبقى
/// الدرس يعمل بمقطعه المعتمد حتى يُعتمد خلفه.
model LessonVideoUpload {
  id           String @id @default(uuid()) @db.Uuid
  lessonId     String @db.Uuid
  uploadedById String @db.Uuid

  /// معرّف Bunny — يبقى محفوظاً بعد حذف الملف نفسه؛ أثر التدقيق لا يكتمل بدونه
  bunnyVideoId String @unique
  fileName     String
  /// من Bunny بعد اكتمال الرفع، لا من العميل. فراغه = رفعة لم تكتمل.
  /// بالميغابايت لا بالبايت: `BigInt` غير مستعمل في المشروع كلّه و`JSON.stringify`
  /// يرمي عليه، فكانت كل استجابة تحمله تعود بـ500. والدقّة دون الميغابايت لا
  /// تعني شيئاً هنا، والوحدة تطابق `video.maxUploadMb`.
  sizeMb          Int?
  durationSeconds Int    @default(0)

  status       LessonVideoStatus @default(PENDING)
  reviewedAt   DateTime?
  reviewedById String?           @db.Uuid
  reviewNote   String?
  /// متى حُذف الملف من Bunny فعلاً — فراغه مع REJECTED يعني حذفاً فاشلاً يُعاد
  purgedAt     DateTime?

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  lesson     Lesson @relation(fields: [lessonId], references: [id], onDelete: Cascade)
  uploadedBy User   @relation("LessonVideoUploader", fields: [uploadedById], references: [id], onDelete: Cascade)
  reviewedBy User?  @relation("LessonVideoReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)

  @@index([status, createdAt])
  @@index([uploadedById, status])
  @@index([lessonId])
  @@map("lesson_video_uploads")
}
```

وأضف العلاقة العكسية داخل `model Lesson` (بعد `quizzes Quiz[]` في السطر ~587):

```prisma
  videoUploads LessonVideoUpload[]
```

وداخل `model User` بجوار بقية العلاقات المسمّاة:

```prisma
  lessonVideoUploads  LessonVideoUpload[] @relation("LessonVideoUploader")
  lessonVideoReviews  LessonVideoUpload[] @relation("LessonVideoReviewer")
```

- [ ] **Step 6: ولّد الهجرة (Prisma 7 لا يعمل تفاعلياً)**

شغّل عنقود Postgres الرمّي أولاً كما في `docs` المشروع، ثم من `apps/api`:

```bash
SHADOW_DATABASE_URL='postgresql://postgres@127.0.0.1:55432/etra_shadow' \
  npx prisma migrate diff --from-migrations prisma/migrations \
  --to-schema prisma/schema.prisma --script -o "$TMPDIR/mig.sql"
mkdir -p "prisma/migrations/$(date +%Y%m%d%H%M%S)_lesson_video_uploads"
mv "$TMPDIR/mig.sql" "prisma/migrations/<المجلّد الذي أنشأته>/migration.sql"
npx prisma migrate deploy
npx prisma generate
```

⚠️ ولّد إلى ملفّ **خارج** `prisma/migrations` أولاً: مجلّد هجرة فارغ داخلها يُفشل المسح نفسه.

- [ ] **Step 7: تأكّد أن التوليد نجح**

Run: `cd apps/api && npx tsc --noEmit -p tsconfig.json`
Expected: PASS — `PrismaClient` يعرف `lessonVideoUpload`.

- [ ] **Step 8: Commit**

```bash
git add apps/api/prisma apps/api/src/modules/settings
git commit -m "$(cat <<'EOF'
feat: مخطط رفعات فيديو الدروس وضوابطها

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: عقد المزوّد — تذكرة TUS وقراءة الفيديو وحذفه

**Files:**
- Modify: `apps/api/src/modules/storage/providers/video-provider.interface.ts`
- Modify: `apps/api/src/modules/storage/providers/bunny.provider.ts:56`
- Test: `apps/api/src/modules/storage/providers/bunny.provider.spec.ts:42`

**Interfaces:**
- Consumes: لا شيء من المهمة ١.
- Produces:
  ```ts
  interface TusUploadTicket {
    videoId: string; libraryId: string; endpoint: string;
    signature: string; expirationTime: number;
  }
  interface RemoteVideo { sizeBytes: number; durationSeconds: number; encoded: boolean }
  // على IVideoProvider:
  createTusUpload(title: string): Promise<TusUploadTicket>;
  getVideo(videoId: string): Promise<RemoteVideo>;
  deleteVideo(videoId: string): Promise<void>;
  ```

- [ ] **Step 1: اكتب الاختبارات الفاشلة**

أضف إلى `bunny.provider.spec.ts`:

```ts
function configuredProvider() {
  return new BunnyVideoProvider({
    get: vi.fn((key: string) =>
      key === 'BUNNY_STREAM_LIBRARY_ID'
        ? 'library-1'
        : key === 'BUNNY_STREAM_API_KEY'
          ? 'secret-api-key'
          : undefined,
    ),
  } as never);
}

describe('BunnyVideoProvider.createTusUpload', () => {
  it('يوقّع التذكرة بصيغة Bunny ولا يسرّب المفتاح', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue({ guid: 'video-1' }),
      }),
    );

    const ticket = await configuredProvider().createTusUpload('درس ١');

    expect(ticket.endpoint).toBe('https://video.bunnycdn.com/tusupload');
    expect(ticket.videoId).toBe('video-1');
    expect(ticket.signature).toBe(
      createHash('sha256')
        .update(`library-1secret-api-key${ticket.expirationTime}video-1`)
        .digest('hex'),
    );
    // ما يصل المتصفّح لا يحوي المفتاح بأي صورة
    expect(JSON.stringify(ticket)).not.toContain('secret-api-key');
  });
});

describe('BunnyVideoProvider.getVideo', () => {
  it('يقرأ الحجم والمدة وحالة الترميز من Bunny', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi
          .fn()
          .mockResolvedValue({ length: 132, storageSize: 4096, status: 4 }),
      }),
    );

    await expect(configuredProvider().getVideo('video-1')).resolves.toEqual({
      sizeBytes: 4096,
      durationSeconds: 132,
      encoded: true,
    });
  });

  it('يعدّ الترميز غير مكتمل ما دام قيد المعالجة', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: vi
          .fn()
          .mockResolvedValue({ length: 0, storageSize: 10, status: 2 }),
      }),
    );

    await expect(configuredProvider().getVideo('v')).resolves.toMatchObject({
      encoded: false,
    });
  });
});

describe('BunnyVideoProvider.deleteVideo', () => {
  it('ينادي Bunny بـDELETE ومفتاح الوصول', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    await configuredProvider().deleteVideo('video-1');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://video.bunnycdn.com/library/library-1/videos/video-1',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('يرمي حين يفشل الحذف — الفشل يجب أن يُرى لا يُبتلع', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await expect(configuredProvider().deleteVideo('v')).rejects.toThrow();
  });
});
```

- [ ] **Step 2: شغّلها وتأكّد أنها تفشل**

Run: `npx vitest run apps/api/src/modules/storage/providers/bunny.provider.spec.ts`
Expected: FAIL — `createTusUpload is not a function`

- [ ] **Step 3: وسّع العقد**

في `video-provider.interface.ts` أضف بعد `CreateVideoUploadResult`:

```ts
/** تذكرة رفع TUS — كل ما يحتاجه المتصفّح، ولا شيء ممّا لا يحتاجه. */
export interface TusUploadTicket {
  videoId: string;
  libraryId: string;
  /** نقطة رفع TUS */
  endpoint: string;
  /** sha256(libraryId + apiKey + expirationTime + videoId) */
  signature: string;
  /** ثوانٍ منذ الحقبة — بعدها تموت التذكرة */
  expirationTime: number;
}

/** ما يعرفه المزوّد عن ملفٍ وصله فعلاً. */
export interface RemoteVideo {
  sizeBytes: number;
  durationSeconds: number;
  /** انتهى الترميز فالمقطع قابل للمشاهدة */
  encoded: boolean;
}
```

وأضف إلى `IVideoProvider`:

```ts
  /** تذكرة رفع مباشر من المتصفّح — المفتاح لا يغادر الخادم */
  createTusUpload(title: string): Promise<TusUploadTicket>;
  /** حقيقة الملف كما يراها المزوّد — لا كما يدّعيها العميل */
  getVideo(videoId: string): Promise<RemoteVideo>;
  deleteVideo(videoId: string): Promise<void>;
```

- [ ] **Step 4: نفّذها في `bunny.provider.ts`**

```ts
/** عمر تذكرة الرفع: أربعٍ وعشرين ساعة تكفي رفعاً بطيئاً يُستأنف بعد انقطاع. */
const UPLOAD_TTL_SECONDS = 24 * 60 * 60;

const TUS_ENDPOINT = 'https://video.bunnycdn.com/tusupload';

/**
 * حالات Bunny: 0 منتظر، 1 قيد المعالجة، 2 قيد الترميز، 3 انتهى،
 * 4 اكتملت الدقّات، 5 فشل. ما دون الثالثة لا يُشاهَد بعد.
 */
const ENCODED_STATUSES = new Set([3, 4]);
```

وداخل الصنف:

```ts
  async createTusUpload(title: string): Promise<TusUploadTicket> {
    const { libraryId, apiKey } = this.requireConfig();
    const { videoId } = await this.createVideoObject(title);
    const expirationTime = Math.floor(Date.now() / 1000) + UPLOAD_TTL_SECONDS;
    const signature = createHash('sha256')
      .update(`${libraryId}${apiKey}${expirationTime}${videoId}`)
      .digest('hex');
    return { videoId, libraryId, endpoint: TUS_ENDPOINT, signature, expirationTime };
  }

  async getVideo(videoId: string): Promise<RemoteVideo> {
    const { libraryId, apiKey } = this.requireConfig();
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos/${videoId}`,
      { headers: { AccessKey: apiKey } },
    );
    if (!res.ok) {
      this.logger.error(`Bunny getVideo failed: ${res.status}`);
      throw new Error('تعذّرت قراءة بيانات الفيديو');
    }
    const video = (await res.json()) as {
      length?: number;
      storageSize?: number;
      status?: number;
    };
    return {
      sizeBytes: video.storageSize ?? 0,
      durationSeconds: video.length ?? 0,
      encoded: ENCODED_STATUSES.has(video.status ?? -1),
    };
  }

  /**
   * حذف الملف من مكتبة Bunny. **يرمي عند الفشل عمداً**: الحذف هنا هو ما
   * يوقف عدّاد الفاتورة، وابتلاع فشله يترك ملفاً مدفوعاً لا يعلم به أحد.
   */
  async deleteVideo(videoId: string): Promise<void> {
    const { libraryId, apiKey } = this.requireConfig();
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos/${videoId}`,
      { method: 'DELETE', headers: { AccessKey: apiKey } },
    );
    if (!res.ok) {
      this.logger.error(`Bunny deleteVideo failed: ${res.status}`);
      throw new Error('فشل حذف الفيديو من المزوّد');
    }
  }

  private requireConfig(): { libraryId: string; apiKey: string } {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    const apiKey = this.config.get<string>('BUNNY_STREAM_API_KEY');
    if (!libraryId || !apiKey) {
      throw new Error('Bunny.net غير مهيّأ (LIBRARY_ID/API_KEY)');
    }
    return { libraryId, apiKey };
  }

  private async createVideoObject(title: string): Promise<{ videoId: string }> {
    const { libraryId, apiKey } = this.requireConfig();
    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', AccessKey: apiKey },
        body: JSON.stringify({ title }),
      },
    );
    if (!res.ok) {
      this.logger.error(`Bunny createUpload failed: ${res.status}`);
      throw new Error('فشل تهيئة رفع الفيديو');
    }
    const video = (await res.json()) as BunnyCreateVideoResponse;
    return { videoId: video.guid };
  }
```

وأعد كتابة `createUpload` القائم ليستعمل `createVideoObject` بدل تكرار النداء.

- [ ] **Step 5: شغّل الاختبارات**

Run: `npx vitest run apps/api/src/modules/storage/providers/bunny.provider.spec.ts`
Expected: PASS (٧ اختبارات)

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/storage/providers
git commit -m "$(cat <<'EOF'
feat: تذكرة رفع TUS وقراءة الفيديو وحذفه في مزوّد Bunny

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: وحدة `lesson-videos` — تذكرة الرفع بحرّاسها

**Files:**
- Create: `apps/api/src/modules/lesson-videos/lesson-videos.service.ts`
- Create: `apps/api/src/modules/lesson-videos/lesson-videos.controller.ts`
- Create: `apps/api/src/modules/lesson-videos/lesson-videos.module.ts`
- Create: `apps/api/src/modules/lesson-videos/dto/lesson-videos.dto.ts`
- Modify: `apps/api/src/app.module.ts` (تسجيل الوحدة بعد `StorageModule`)
- Modify: `apps/api/src/modules/storage/storage.module.ts` (تصدير `VIDEO_PROVIDER`)
- Test: `apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`

**Interfaces:**
- Consumes: `IVideoProvider.createTusUpload` (المهمة ٢)، `prisma.lessonVideoUpload` (المهمة ١)، `SettingsService.get('video.maxUploadMb' | 'video.mentorQuota')`, `CourseAccessService.ensureCanManageCourse(user, courseId)`.
- Produces: `LessonVideosService.requestUpload(user, dto): Promise<{ uploadId: string } & TusUploadTicket>` حيث `dto = { lessonId: string; fileName: string; sizeBytes: number }`.

- [ ] **Step 1: اكتب الاختبار الفاشل**

```ts
// apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LessonVideosService } from './lesson-videos.service';

const ADMIN = { id: 'admin-1', role: 'ADMIN' } as never;
const MENTOR = { id: 'mentor-1', role: 'MENTOR' } as never;

function makeService(overrides: Record<string, unknown> = {}) {
  const prisma = {
    lesson: {
      findFirst: vi.fn().mockResolvedValue({
        id: 'lesson-1',
        module: { courseId: 'course-1' },
      }),
    },
    lessonVideoUpload: {
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockImplementation(({ data }) => ({ id: 'up-1', ...data })),
    },
    ...overrides,
  };
  const video = {
    createTusUpload: vi.fn().mockResolvedValue({
      videoId: 'video-1',
      libraryId: 'library-1',
      endpoint: 'https://video.bunnycdn.com/tusupload',
      signature: 'sig',
      expirationTime: 1,
    }),
    deleteVideo: vi.fn().mockResolvedValue(undefined),
  };
  const settings = {
    get: vi.fn(async (key: string) =>
      key === 'video.maxUploadMb' ? 2048 : 10,
    ),
  };
  const access = { ensureCanManageCourse: vi.fn().mockResolvedValue({}) };
  const notifications = { create: vi.fn(), notifyAdmins: vi.fn() };
  const service = new LessonVideosService(
    prisma as never,
    video as never,
    settings as never,
    access as never,
    notifications as never,
  );
  return { service, prisma, video, settings, access, notifications };
}

const DTO = { lessonId: 'lesson-1', fileName: 'درس.mp4', sizeBytes: 1024 };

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
        create: vi.fn().mockImplementation(({ data }) => ({ id: 'up-1', ...data })),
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
```

- [ ] **Step 2: شغّله وتأكّد أنه يفشل**

Run: `npx vitest run apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`
Expected: FAIL — الملف غير موجود.

- [ ] **Step 3: اكتب الـDTO**

```ts
// apps/api/src/modules/lesson-videos/dto/lesson-videos.dto.ts
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const requestUploadSchema = z.object({
  lessonId: z.string().uuid(),
  fileName: z.string().min(1).max(200),
  /**
   * حجم الملف كما يراه المتصفّح — للرفض **المبكر** قبل إنشاء أي شيء في
   * Bunny. الحقيقة تُقرأ لاحقاً من المزوّد في `complete`، فالكذب هنا لا
   * يمرّر شيئاً؛ يوفّر رحلةَ رفعٍ كاملة تنتهي بالرفض.
   */
  sizeBytes: z.number().int().positive(),
});

export const reviewUploadSchema = z.object({
  note: z.string().trim().min(3).max(500),
});

export class RequestUploadDto extends createZodDto(requestUploadSchema) {}
export class ReviewUploadDto extends createZodDto(reviewUploadSchema) {}
```

- [ ] **Step 4: اكتب الخدمة (هذه المهمة: `requestUpload` فقط)**

```ts
// apps/api/src/modules/lesson-videos/lesson-videos.service.ts
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../database/prisma/prisma.service';
import { CourseAccessService } from '../courses/course-access.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SettingsService } from '../settings/settings.service';
import {
  VIDEO_PROVIDER,
  type IVideoProvider,
} from '../storage/providers/video-provider.interface';
import type { RequestUploadDto } from './dto/lesson-videos.dto';

/**
 * رفع مقاطع الدروس عبر المنصة — بديلٌ ليوتيوب لا نظيرٌ له.
 *
 * يوتيوب لا يكلّف إترا شيئاً؛ وكل مقطع هنا يكلّف تخزيناً وترميزاً وحزمة نقل.
 * لذلك يمرّ هذا المسار بثلاثة صنابير: حدّ حجم، وسقف عدد لكل مرشد، وموافقة
 * أدمن قبل أن يراه أي طالب.
 */
@Injectable()
export class LessonVideosService {
  private readonly logger = new Logger(LessonVideosService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_PROVIDER) private readonly video: IVideoProvider,
    private readonly settings: SettingsService,
    private readonly access: CourseAccessService,
    private readonly notifications: NotificationsService,
  ) {}

  async requestUpload(user: AuthUser, dto: RequestUploadDto) {
    const lesson = await this.ensureManageableLesson(user, dto.lessonId);

    const maxMb = await this.settings.get('video.maxUploadMb');
    if (dto.sizeBytes > maxMb * 1024 * 1024) {
      throw new BadRequestException(
        `حجم المقطع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
      );
    }

    // الأدمن هو المُراجِع، فلا معنى لسقفٍ يحاسبه على ما يعتمده بنفسه.
    if (user.role !== ROLES.ADMIN) {
      const quota = await this.settings.get('video.mentorQuota');
      const live = await this.prisma.lessonVideoUpload.count({
        where: {
          uploadedById: user.id,
          status: { in: ['PENDING', 'APPROVED'] },
        },
      });
      if (live >= quota) {
        throw new BadRequestException(
          `بلغت سقف المقاطع المرفوعة (${quota}). احذف مقطعاً قديماً أو استعمل رابط يوتيوب.`,
        );
      }
    }

    // التذكرة تُطلب **بعد** كل الحرّاس: نداء ناجح هنا يخلق كائناً في Bunny،
    // ورميُ خطأٍ بعده يترك يتيماً لا يحذفه أحد.
    const ticket = await this.video.createTusUpload(
      `${lesson.id} — ${dto.fileName}`,
    );

    const upload = await this.prisma.lessonVideoUpload.create({
      data: {
        lessonId: lesson.id,
        uploadedById: user.id,
        bunnyVideoId: ticket.videoId,
        fileName: dto.fileName,
        status: 'PENDING',
      },
    });

    return { uploadId: upload.id, ...ticket };
  }

  private async ensureManageableLesson(user: AuthUser, lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null },
      include: { module: true },
    });
    if (!lesson) throw new NotFoundException('الدرس غير موجود');
    await this.access.ensureCanManageCourse(user, lesson.module.courseId);
    return lesson;
  }
}
```

- [ ] **Step 5: اكتب المتحكّم والوحدة**

```ts
// apps/api/src/modules/lesson-videos/lesson-videos.controller.ts
import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RequestUploadDto } from './dto/lesson-videos.dto';
import { LessonVideosService } from './lesson-videos.service';

@ApiTags('lesson-videos')
@ApiBearerAuth()
@Controller('lesson-videos')
export class LessonVideosController {
  constructor(private readonly service: LessonVideosService) {}

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post('upload')
  requestUpload(@CurrentUser() user: AuthUser, @Body() dto: RequestUploadDto) {
    return this.service.requestUpload(user, dto);
  }
}
```

```ts
// apps/api/src/modules/lesson-videos/lesson-videos.module.ts
import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { StorageModule } from '../storage/storage.module';
import { LessonVideosController } from './lesson-videos.controller';
import { LessonVideosService } from './lesson-videos.service';

@Module({
  imports: [CoursesModule, StorageModule, SettingsModule, NotificationsModule],
  controllers: [LessonVideosController],
  providers: [LessonVideosService],
})
export class LessonVideosModule {}
```

وفي `storage.module.ts` أضف `VIDEO_PROVIDER` إلى `exports` (وإلا لم تجده الوحدة الجديدة):

```ts
  exports: [StorageService, VIDEO_PROVIDER],
```

وفي `app.module.ts` أضف `LessonVideosModule` بعد `StorageModule` في مصفوفة `imports` مع استيرادها في الأعلى.

- [ ] **Step 6: شغّل الاختبارات**

Run: `npx vitest run apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`
Expected: PASS (٥ اختبارات)

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/modules/lesson-videos apps/api/src/modules/storage/storage.module.ts apps/api/src/app.module.ts
git commit -m "$(cat <<'EOF'
feat: تذكرة رفع مقطع الدرس بحدّ حجم وسقف لكل مرشد

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: إكمال الرفع وإلغاؤه وقائمة المرشد

**Files:**
- Modify: `apps/api/src/modules/lesson-videos/lesson-videos.service.ts`
- Modify: `apps/api/src/modules/lesson-videos/lesson-videos.controller.ts`
- Test: `apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`

**Interfaces:**
- Consumes: `IVideoProvider.getVideo`/`deleteVideo` (المهمة ٢)، `requestUpload` (المهمة ٣).
- Produces:
  - `completeUpload(user, uploadId): Promise<LessonVideoUpload>` — يقرأ الحقيقة من المزوّد، ويعتمد ذاتياً رفعة الأدمن.
  - `cancelUpload(user, uploadId): Promise<{ ok: true }>`
  - `listMine(user, lessonId?): Promise<LessonVideoUpload[]>`
  - `approve(admin, uploadId)` و`reject(admin, uploadId, note)` تأتيان في المهمة ٥؛ `completeUpload` ينادي `approve` داخلياً للأدمن.

- [ ] **Step 1: اكتب الاختبارات الفاشلة**

أضف إلى ملف الاختبار نفسه:

```ts
function pendingUpload(overrides = {}) {
  return {
    id: 'up-1',
    lessonId: 'lesson-1',
    uploadedById: 'mentor-1',
    bunnyVideoId: 'video-1',
    status: 'PENDING',
    createdAt: new Date('2026-01-01'),
    sizeMb: null,
    lesson: { id: 'lesson-1', module: { courseId: 'course-1' } },
    ...overrides,
  };
}

describe('LessonVideosService.completeUpload', () => {
  it('يسجّل الحجم والمدة من المزوّد لا من العميل', async () => {
    const update = vi.fn().mockResolvedValue({});
    const { service, video } = makeService({
      lessonVideoUpload: {
        findFirst: vi.fn().mockResolvedValue(pendingUpload()),
        update,
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn(),
      },
    });
    video.getVideo = vi
      .fn()
      .mockResolvedValue({ sizeBytes: 5000, durationSeconds: 90, encoded: true });

    await service.completeUpload(MENTOR, 'up-1');

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sizeMb: 1,
          durationSeconds: 90,
        }),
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
```

- [ ] **Step 2: شغّلها وتأكّد أنها تفشل**

Run: `npx vitest run apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`
Expected: FAIL — `completeUpload is not a function`

- [ ] **Step 3: أضف الدوال إلى الخدمة**

```ts
  /**
   * إعلان اكتمال الرفع — **والحقيقة تُقرأ من المزوّد**.
   *
   * ما يقوله العميل عن حجم ملفه وعدٌ لا إثبات: متصفّحٌ معدَّل يعلن ميغابايت
   * ويرفع جيغابايت. هنا نسأل Bunny عمّا وصله فعلاً، والمخالف يُحذف فوراً بدل
   * أن يبقى مدفوعاً في المكتبة.
   */
  async completeUpload(user: AuthUser, uploadId: string) {
    const upload = await this.ensureOwnUpload(user, uploadId);
    const remote = await this.video.getVideo(upload.bunnyVideoId);

    const maxMb = await this.settings.get('video.maxUploadMb');
    if (remote.sizeBytes > maxMb * 1024 * 1024) {
      await this.purge(upload.bunnyVideoId);
      await this.prisma.lessonVideoUpload.update({
        where: { id: upload.id },
        data: {
          status: 'REJECTED',
          reviewNote: `تجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
          reviewedAt: new Date(),
          purgedAt: new Date(),
        },
      });
      throw new BadRequestException(
        `حجم المقطع المرفوع يتجاوز الحدّ المسموح (${maxMb} ميغابايت)`,
      );
    }

    const completed = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: {
        sizeMb: Math.ceil(remote.sizeBytes / (1024 * 1024)),
        durationSeconds: remote.durationSeconds,
      },
    });

    // رفعة الأدمن تُعتمد ذاتياً: هو المُراجِع، وإدخاله طابوراً ينتظر فيه
    // نفسه عبثٌ ظاهر.
    if (user.role === ROLES.ADMIN) {
      return this.approve(user, upload.id);
    }

    await this.notifications.notifyAdmins({
      type: 'SYSTEM',
      title: 'مقطع درس بانتظار المراجعة',
      message: `رفع ${user.email ?? 'مرشد'} مقطعاً عبر المنصة ينتظر موافقتك.`,
      data: { uploadId: upload.id, lessonId: upload.lessonId },
      dedupeKey: `lesson-video:${upload.id}`,
    });
    return completed;
  }

  /** إلغاء رفعة لم تُراجَع بعد — يحرّر مقعدها من السقف ويوقف تكلفتها. */
  async cancelUpload(user: AuthUser, uploadId: string) {
    const upload = await this.ensureOwnUpload(user, uploadId);
    await this.purge(upload.bunnyVideoId);
    await this.prisma.lessonVideoUpload.delete({ where: { id: upload.id } });
    return { ok: true as const };
  }

  listMine(user: AuthUser, lessonId?: string) {
    return this.prisma.lessonVideoUpload.findMany({
      where: {
        uploadedById: user.id,
        ...(lessonId ? { lessonId } : {}),
        status: { not: 'REPLACED' },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /** رفعة المستخدم نفسه وهي `PENDING` — غيرها لا يُعدَّل من هذا المسار. */
  private async ensureOwnUpload(user: AuthUser, uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, uploadedById: user.id, status: 'PENDING' },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    return upload;
  }

  /**
   * حذف الملف من المزوّد. لا يرمي: قرار قاعدتنا لا يجوز أن يسقط بسبب عطل
   * شبكة عند Bunny — و`purgedAt` الفارغ هو ما يبقي الفشل مرئياً قابلاً
   * للإعادة.
   */
  private async purge(bunnyVideoId: string): Promise<boolean> {
    try {
      await this.video.deleteVideo(bunnyVideoId);
      return true;
    } catch (error) {
      this.logger.error(`تعذّر حذف ${bunnyVideoId} من المزوّد`, error as Error);
      return false;
    }
  }
```

⚠️ `approve` تُكتب في المهمة ٥؛ اكتب هنا نسخة مؤقّتة تُلقي `NotImplementedException` **فقط إن كنت تنفّذ المهمتين منفصلتين**، وإلا نفّذ المهمة ٥ قبل تشغيل اختبار «الأدمن يُعتمد ذاتياً».

- [ ] **Step 4: أضف المسارات إلى المتحكّم**

```ts
  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post(':id/complete')
  @HttpCode(HttpStatus.OK)
  complete(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.completeUpload(user, id);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Delete(':id')
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancelUpload(user, id);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Get('mine')
  mine(@CurrentUser() user: AuthUser, @Query('lessonId') lessonId?: string) {
    return this.service.listMine(user, lessonId);
  }
```

⚠️ رتّب `@Get('mine')` **قبل** أي مسار بمعامل (`:id`) وإلا ابتلعه، كما هو منصوص في `student-verification.controller.ts:38-41`.

- [ ] **Step 5: شغّل الاختبارات**

Run: `npx vitest run apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/lesson-videos
git commit -m "$(cat <<'EOF'
feat: إكمال رفعة المقطع بقراءة حقيقتها من المزوّد وإلغاؤها

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: طابور الأدمن — معاينة واعتماد ورفض

**Files:**
- Modify: `apps/api/src/modules/lesson-videos/lesson-videos.service.ts`
- Modify: `apps/api/src/modules/lesson-videos/lesson-videos.controller.ts`
- Test: `apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`

**Interfaces:**
- Consumes: `completeUpload` (المهمة ٤)، `IVideoProvider.getPlaybackUrl`/`deleteVideo`.
- Produces:
  - `listPending(): Promise<...>` — رفعات `PENDING` اكتمل رفعها (`sizeMb` غير فارغ) فقط.
  - `previewUrl(admin, uploadId): Promise<{ url: string }>`
  - `approve(admin, uploadId): Promise<LessonVideoUpload>`
  - `reject(admin, uploadId, note): Promise<LessonVideoUpload>`

- [ ] **Step 1: اكتب الاختبارات الفاشلة**

```ts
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
        findFirst: vi.fn().mockResolvedValue(
          pendingUpload({ sizeMb: 1, durationSeconds: 90 }),
        ),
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
```

- [ ] **Step 2: شغّلها وتأكّد أنها تفشل**

Run: `npx vitest run apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`
Expected: FAIL — `approve is not a function`

- [ ] **Step 3: أضف الدوال**

```ts
  /** طابور المراجعة — الرفعات المكتملة وحدها؛ غير المكتملة لا شيء فيها يُراجَع. */
  listPending() {
    return this.prisma.lessonVideoUpload.findMany({
      where: { status: 'PENDING', sizeMb: { not: null } },
      orderBy: { createdAt: 'asc' },
      include: {
        uploadedBy: { select: { id: true, name: true, email: true } },
        lesson: {
          select: {
            id: true,
            title: true,
            module: { select: { course: { select: { id: true, title: true } } } },
          },
        },
      },
      take: 100,
    });
  }

  /**
   * رابط معاينة للمُراجِع.
   *
   * لا يمرّ بـ`StorageService.getVideoPlaybackUrl`: حارسه يبحث عن **درسٍ**
   * يحمل هذا المعرّف، والمقطع قيد المراجعة ليس في أي درس بعد — فكان الأدمن
   * يقابَل بـ404 على ما يُطلب منه مراجعته. الصلاحية هنا الدور نفسه.
   */
  async previewUrl(uploadId: string): Promise<{ url: string }> {
    const upload = await this.prisma.lessonVideoUpload.findUnique({
      where: { id: uploadId },
      select: { bunnyVideoId: true },
    });
    if (!upload) throw new NotFoundException('الرفعة غير موجودة');
    return { url: this.video.getPlaybackUrl(upload.bunnyVideoId) };
  }

  async approve(admin: AuthUser, uploadId: string) {
    const upload = await this.ensureReviewable(uploadId);
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: upload.lessonId, deletedAt: null },
    });
    if (!lesson) throw new NotFoundException('الدرس غير موجود');

    /*
     * تعارض: رفعةٌ أحدث اعتُمدت بينما كانت هذه في الطابور. اعتمادها الآن
     * يعيد الدرس إلى مقطع أقدم بلا أن يقصد الأدمن ذلك — والأصل أن يُرفض
     * صراحةً لا أن يُدهس صامتاً.
     */
    const current = await this.prisma.lessonVideoUpload.findFirst({
      where: { lessonId: lesson.id, status: 'APPROVED' },
      orderBy: { createdAt: 'desc' },
    });
    if (current && current.createdAt > upload.createdAt) {
      throw new ConflictException(
        'اعتُمد مقطع أحدث لهذا الدرس. حدّث الطابور قبل الاعتماد.',
      );
    }

    const previous = lesson.bunnyVideoId;
    await this.prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        bunnyVideoId: upload.bunnyVideoId,
        ...(upload.durationSeconds > 0
          ? { durationSeconds: upload.durationSeconds }
          : {}),
      },
    });

    // المعتمد السابق يصير REPLACED ويُحذف: درسٌ واحد لا يحتاج نسختين مدفوعتين.
    if (previous && previous !== upload.bunnyVideoId) {
      await this.prisma.lessonVideoUpload.updateMany({
        where: { lessonId: lesson.id, status: 'APPROVED' },
        data: { status: 'REPLACED', purgedAt: new Date() },
      });
      await this.purge(previous);
    }

    const approved = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: {
        status: 'APPROVED',
        reviewedAt: new Date(),
        reviewedById: admin.id,
      },
    });

    if (upload.uploadedById !== admin.id) {
      await this.notifications.create({
        userId: upload.uploadedById,
        type: 'SYSTEM',
        title: 'اعتُمد مقطع درسك',
        message: 'صار المقطع ظاهراً لطلاب المعسكر.',
        data: { uploadId: upload.id, lessonId: upload.lessonId },
      });
    }
    return approved;
  }

  async reject(admin: AuthUser, uploadId: string, note: string) {
    const upload = await this.ensureReviewable(uploadId);
    const purged = await this.purge(upload.bunnyVideoId);

    const rejected = await this.prisma.lessonVideoUpload.update({
      where: { id: upload.id },
      data: {
        status: 'REJECTED',
        reviewNote: note,
        reviewedAt: new Date(),
        reviewedById: admin.id,
        purgedAt: purged ? new Date() : null,
      },
    });

    await this.notifications.create({
      userId: upload.uploadedById,
      type: 'SYSTEM',
      title: 'لم يُعتمد مقطع درسك',
      message: note,
      data: { uploadId: upload.id, lessonId: upload.lessonId },
    });
    return rejected;
  }

  private async ensureReviewable(uploadId: string) {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, status: 'PENDING' },
    });
    if (!upload) throw new NotFoundException('لا توجد رفعة منتظرة بهذا المعرّف');
    return upload;
  }
```

- [ ] **Step 4: أضف مسارات الأدمن إلى المتحكّم**

```ts
  @Roles(ROLES.ADMIN)
  @Get('admin/pending')
  pending() {
    return this.service.listPending();
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/:id/preview')
  preview(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.previewUrl(id);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.approve(user, id);
  }

  @Roles(ROLES.ADMIN)
  @Post('admin/:id/reject')
  @HttpCode(HttpStatus.OK)
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewUploadDto,
  ) {
    return this.service.reject(user, id, dto.note);
  }
```

⚠️ ضع مسارات `admin/*` **قبل** `:id/complete` في ترتيب التصريح.

- [ ] **Step 5: شغّل الاختبارات**

Run: `npx vitest run apps/api/src/modules/lesson-videos/`
Expected: PASS (كل اختبارات الوحدة)

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/modules/lesson-videos
git commit -m "$(cat <<'EOF'
feat: طابور مراجعة مقاطع الدروس واعتمادها ورفضها

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: سدّ تجاوز الموافقة، وإظهار «قيد المراجعة» للطالب

**Files:**
- Modify: `apps/api/src/modules/content/dto/content.dto.ts:22`
- Modify: `apps/api/src/modules/courses/courses.prisma.repository.ts:84`
- Modify: `packages/types/src/course.types.ts:34`
- Modify: `apps/web/prototype/pages/learnScreens.tsx:568`
- Test: `apps/api/src/modules/content/content.dto.spec.ts` (جديد)

**Interfaces:**
- Consumes: نموذج `LessonVideoUpload` (المهمة ١).
- Produces: حقل `_count.videoUploads: number` على كل درس في `GET /courses/:id/structure`، ونوع `CourseLesson._count?: { videoUploads: number }`.

- [ ] **Step 1: اكتب اختبار الانحدار الأمني**

```ts
// apps/api/src/modules/content/content.dto.spec.ts
import { describe, expect, it } from 'vitest';
import { createLessonSchema, updateLessonSchema } from './dto/content.dto';

/**
 * `bunnyVideoId` لا يُكتب إلا من مسار الاعتماد. لو قَبِله مخطّط الدرس لصار
 * كل بناء الموافقة قابلاً للتجاوز بطلب PATCH واحد يكتب معرّف مقطعٍ لم يُراجَع.
 */
describe('مخطّط الدرس لا يقبل معرّف فيديو المنصة', () => {
  it('يُسقطه من الإنشاء', () => {
    const parsed = createLessonSchema.parse({
      moduleId: '11111111-1111-4111-8111-111111111111',
      title: 'درس',
      bunnyVideoId: 'مهرَّب',
    } as never);
    expect(parsed).not.toHaveProperty('bunnyVideoId');
  });

  it('يُسقطه من التعديل', () => {
    const parsed = updateLessonSchema.parse({ bunnyVideoId: 'مهرَّب' } as never);
    expect(parsed).not.toHaveProperty('bunnyVideoId');
  });
});
```

- [ ] **Step 2: شغّله وتأكّد أنه يفشل**

Run: `npx vitest run apps/api/src/modules/content/content.dto.spec.ts`
Expected: FAIL — `bunnyVideoId` يمرّ حالياً.

- [ ] **Step 3: احذف الحقل من المخطّط**

في `content.dto.ts` احذف سطر `bunnyVideoId: z.string().optional(),` وضع مكانه تعليقاً:

```ts
  // `bunnyVideoId` **ليس هنا عمداً**: يُكتب من `POST /lesson-videos/admin/:id/approve`
  // وحده. قبولُه هنا يجعل الموافقة كلها قابلة للتجاوز بطلب واحد.
```

(zod يُسقط المفاتيح الزائدة افتراضياً، فالاختبار يمرّ بمجرد الحذف.)

- [ ] **Step 4: شغّل الاختبار**

Run: `npx vitest run apps/api/src/modules/content/content.dto.spec.ts`
Expected: PASS

- [ ] **Step 5: احذف مقاطع الدرس من المزوّد عند حذفه**

`ContentService.deleteLesson` حذفٌ ناعم (`deletedAt`)، فلا يُشغّل حذف Prisma المتتالي — أي أن حذف الدرس اليوم يترك مقاطعه في مكتبة Bunny تُدفَع إلى الأبد بلا شيء يشير إليها.

أضف إلى `LessonVideosService` (المهمة ٥):

```ts
  /**
   * تنظيف مقاطع درسٍ حُذف. الحذف عندنا ناعم، فلا حذفَ متتالياً يُشغَّل —
   * وبدون هذا يبقى كل مقطع في درسٍ محذوف يُدفَع عنه إلى الأبد.
   */
  async purgeLessonVideos(lessonId: string): Promise<void> {
    const uploads = await this.prisma.lessonVideoUpload.findMany({
      where: { lessonId, purgedAt: null },
      select: { id: true, bunnyVideoId: true },
    });
    for (const upload of uploads) {
      if (await this.purge(upload.bunnyVideoId)) {
        await this.prisma.lessonVideoUpload.update({
          where: { id: upload.id },
          data: { purgedAt: new Date() },
        });
      }
    }
  }
```

صدّرها من `LessonVideosModule` (`exports: [LessonVideosService]`)، واستوردها في `ContentModule`، ثم في `ContentService.deleteLesson` (`content.service.ts:63`) بعد `update` مباشرة:

```ts
    await this.videos.purgeLessonVideos(id);
```

واختبرها في `apps/api/src/modules/lesson-videos/lesson-videos.service.spec.ts`:

```ts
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
```

Run: `npx vitest run apps/api/src/modules/lesson-videos/`
Expected: PASS

- [ ] **Step 6: أضف عدّاد الرفعات المنتظرة إلى هيكل الدورة**

في `courses.prisma.repository.ts` داخل `lessons.include` (السطر ~84) أضف:

```ts
                // عدّاد لا قائمة: الطالب يحتاج أن يعرف «قيد المراجعة» فقط،
                // ولا شأن له بمعرّفات المقاطع غير المعتمدة.
                _count: { select: { videoUploads: { where: { status: 'PENDING' } } } },
```

وفي `packages/types/src/course.types.ts` بجوار `bunnyVideoId` أضف:

```ts
  _count?: { videoUploads: number };
```

ثم `pnpm --filter @etra/types build` إن كان للحزمة بناء (`packages/types/dist` موجود).

- [ ] **Step 7: أظهر الحالة للطالب**

في `learnScreens.tsx` بدّل السطر الأخير من `LessonMedia` (السطر ~568):

```tsx
  // لا مقطع معتمد. رفعةٌ منتظرة تعني أن الدرس ليس ناقصاً بل ينتظر الإدارة —
  // والفرق بين الرسالتين هو الفرق بين «المرشد تكاسل» و«الطابور يتحرّك».
  if ((lesson._count?.videoUploads ?? 0) > 0) {
    return <p className="student-empty-line">الفيديو قيد مراجعة الإدارة.</p>
  }

  return <p className="student-empty-line">لم يُرفَع فيديو هذا الدرس بعد.</p>
```

وأضف `_count?: { videoUploads: number }` إلى نوع `CourseLesson` المحلي في `learnScreens.tsx:48` وإلى `apps/web/lib/queries.ts:257`.

- [ ] **Step 8: شغّل اختبارات الواجهة والباكند المتأثّرة**

Run: `npx vitest run apps/web/prototype/pages/learn-preview.spec.ts apps/api/src/modules/content/`
Expected: PASS

- [ ] **Step 9: Commit**

```bash
git add apps/api/src/modules/content apps/api/src/modules/courses apps/api/src/modules/lesson-videos packages/types apps/web
git commit -m "$(cat <<'EOF'
feat: منع كتابة معرّف المقطع خارج الاعتماد وإظهار «قيد المراجعة»

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: واجهة المرشد — رفع حقيقي عبر TUS

**Files:**
- Create: `apps/web/prototype/components/LessonVideoUploader/LessonVideoUploader.tsx`
- Create: `apps/web/prototype/components/LessonVideoUploader/LessonVideoUploader.spec.ts`
- Modify: `apps/web/prototype/pages/mentorAuthoring.tsx:86-146` و`:775-782`
- Modify: `apps/web/package.json` (إضافة `tus-js-client`)
- Modify: `apps/web/prototype/pages/mentor-authoring.css` (أنماط الرافع)

**Interfaces:**
- Consumes: `POST /lesson-videos/upload` و`POST /lesson-videos/:id/complete` و`DELETE /lesson-videos/:id` و`GET /lesson-videos/mine?lessonId=` (المهام ٣–٤)، ومساعدات `backendPost`/`backendGet`/`backendDelete` من `apps/web/prototype/lib/backendClient.ts:135`.
- Produces: مكوّن `<LessonVideoUploader lessonId={...} />`.

- [ ] **Step 1: ثبّت العميل**

```bash
pnpm --filter @etra/web add tus-js-client
```

- [ ] **Step 2: اكتب الاختبار الفاشل**

`LessonVideoUploader.spec.ts` — على نمط اختبارات المصدر في المشروع (`YouTubeVideo.spec.ts`)، يقرأ نصّ الملف ويتحقّق من ثلاث حقائق لا تحتاج DOM:

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./LessonVideoUploader.tsx', import.meta.url),
  'utf8',
)

describe('LessonVideoUploader', () => {
  it('يرفع إلى نقطة TUS التي يعطيها الخادم لا إلى عنوان مكتوب في الواجهة', () => {
    expect(source).toContain('ticket.endpoint')
    expect(source).not.toContain('video.bunnycdn.com')
  })

  it('لا يذكر مفتاح Bunny بأي صورة', () => {
    expect(source).not.toMatch(/AccessKey|API_KEY/)
  })

  it('يستدعي complete بعد نجاح الرفع — وإلا بقيت الرفعة غير مكتملة', () => {
    expect(source).toContain('/complete')
  })
})
```

- [ ] **Step 3: شغّله وتأكّد أنه يفشل**

Run: `npx vitest run apps/web/prototype/components/LessonVideoUploader/`
Expected: FAIL — الملف غير موجود.

- [ ] **Step 4: اكتب المكوّن**

```tsx
// apps/web/prototype/components/LessonVideoUploader/LessonVideoUploader.tsx
import { useCallback, useEffect, useState } from 'react'
import * as tus from 'tus-js-client'
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPost,
} from '../../lib/backendClient'

type Ticket = {
  uploadId: string
  videoId: string
  libraryId: string
  endpoint: string
  signature: string
  expirationTime: number
}

type Upload = {
  id: string
  fileName: string
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  reviewNote: string | null
  sizeMb: number | null
}

/**
 * رفع مقطع الدرس عبر المنصة — **بديل يوتيوب لا نظيره**.
 *
 * يوتيوب لا يكلّف إترا شيئاً، وكل مقطع هنا يكلّف. لذلك الزرّ ثانويّ ومطويّ،
 * ولا يُعرَض إلا بعد أن يقرأ المرشد أن يوتيوب هو المعتمد. والملف يذهب من
 * المتصفّح إلى Bunny مباشرة (TUS)، فلا يمرّ بخادمنا ولا يعبره مفتاح.
 */
export function LessonVideoUploader({ lessonId }: { lessonId: string }) {
  const [uploads, setUploads] = useState<Upload[]>([])
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setUploads(await backendGet<Upload[]>(`/lesson-videos/mine?lessonId=${lessonId}`))
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر جلب حالة المقاطع'))
    }
  }, [lessonId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleFile(file: File) {
    setError(null)
    setProgress(0)
    let ticket: Ticket
    try {
      ticket = await backendPost<Ticket>('/lesson-videos/upload', {
        lessonId,
        fileName: file.name,
        sizeBytes: file.size,
      })
    } catch (err) {
      setProgress(null)
      setError(backendErrorMessage(err, 'تعذّرت تهيئة الرفع'))
      return
    }

    const upload = new tus.Upload(file, {
      endpoint: ticket.endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        AuthorizationSignature: ticket.signature,
        AuthorizationExpire: String(ticket.expirationTime),
        VideoId: ticket.videoId,
        LibraryId: ticket.libraryId,
      },
      metadata: { filetype: file.type, title: file.name },
      onProgress(sent, total) {
        setProgress(Math.round((sent / total) * 100))
      },
      onError(err) {
        setProgress(null)
        setError(err.message)
        // رفعة لم تكتمل تشغل مقعداً من السقف — نحرّرها فوراً.
        void backendDelete(`/lesson-videos/${ticket.uploadId}`).catch(() => {})
      },
      async onSuccess() {
        setProgress(null)
        try {
          await backendPost(`/lesson-videos/${ticket.uploadId}/complete`, {})
        } catch (err) {
          setError(backendErrorMessage(err, 'تعذّر تأكيد اكتمال الرفع'))
        }
        void refresh()
      },
    })
    upload.start()
  }

  const pending = uploads.find((item) => item.status === 'PENDING')
  const rejected = uploads.find((item) => item.status === 'REJECTED')

  return (
    <div className="lesson-video-uploader">
      {progress !== null ? (
        <p className="lesson-video-uploader__progress">جارٍ الرفع… {progress}%</p>
      ) : pending ? (
        <p className="lesson-video-uploader__badge">
          المقطع «{pending.fileName}» قيد مراجعة الإدارة.
        </p>
      ) : (
        <label className="etra-btn etra-btn--ghost etra-btn--sm">
          تعذّر عليّ يوتيوب — أرفع المقطع عبر المنصة
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void handleFile(file)
            }}
          />
        </label>
      )}
      {rejected ? (
        <p className="lesson-video-uploader__rejected">
          لم يُعتمد المقطع السابق: {rejected.reviewNote}
        </p>
      ) : null}
      {error ? <p className="lesson-video-uploader__error">{error}</p> : null}
    </div>
  )
}
```

- [ ] **Step 5: صِل المكوّن بشاشة التأليف**

في `mentorAuthoring.tsx`:
1. احذف `bunnyVideoId` من `LessonDraft` (السطر 93)، ومن `emptyLessonDraft` (السطر 106)، ومن `draftFromLesson` (السطر 120)، ومن `lessonPayload` (السطران 141-143).
2. احذف حقل الإدخال في السطر ~780 وضع مكانه:

```tsx
            <label className="mentor-field">
              رابط يوتيوب
              <input value={draft.videoUrl} onChange={(e) => set("videoUrl", e.target.value)} />
              <small>الطريقة المعتمَدة في إترا — لا تكلّف المنصة شيئاً.</small>
            </label>
            {editingLesson?.lessonId ? (
              <LessonVideoUploader lessonId={editingLesson.lessonId} />
            ) : (
              <small>احفظ الدرس أولاً ليمكن رفع مقطع له.</small>
            )}
```

- [ ] **Step 6: شغّل الاختبارات**

Run: `npx vitest run apps/web/prototype/components/LessonVideoUploader/ apps/web/prototype/pages/`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add apps/web
git commit -m "$(cat <<'EOF'
feat: رافع مقاطع الدروس في شاشة المرشد عبر TUS

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: شاشة الأدمن — طابور المراجعة

**Files:**
- Create: `apps/web/prototype/pages/adminLessonVideos.tsx`
- Modify: `apps/web/prototype/AppRoutes.tsx:49` (استيراد) و`:313` (مسار)
- Modify: `apps/web/prototype/nav/config.ts:207` (بند في مجموعة «المحتوى»)
- Modify: `apps/web/prototype/dashboard-contracts.ts:554` (تسجيل العقد)
- Test: `apps/web/prototype/pages/admin-dashboard-data.spec.ts` (يعمل تلقائياً على العقود)

**Interfaces:**
- Consumes: `GET /lesson-videos/admin/pending`, `GET /lesson-videos/admin/:id/preview`, `POST /lesson-videos/admin/:id/approve`, `POST /lesson-videos/admin/:id/reject` (المهمة ٥).
- Produces: مسار `/admin/lesson-videos`.

- [ ] **Step 1: سجّل العقد أولاً (اختبار العقود يفشل بلا شاشة)**

في `dashboard-contracts.ts` بعد عقد `/admin/student-verification`:

```ts
  {
    route: "/admin/lesson-videos",
    role: "ADMIN",
    source: "apps/web/prototype/pages/adminLessonVideos.tsx",
    reads: ["/lesson-videos/admin/pending", "/lesson-videos/admin/:id/preview"],
    writes: [
      "/lesson-videos/admin/:id/approve",
      "/lesson-videos/admin/:id/reject",
    ],
  },
```

- [ ] **Step 2: شغّل اختبار العقود وتأكّد أنه يفشل**

Run: `npx vitest run apps/web/prototype/pages/admin-dashboard-data.spec.ts`
Expected: FAIL — الملف المصدر غير موجود.

- [ ] **Step 3: اكتب الشاشة**

```tsx
// apps/web/prototype/pages/adminLessonVideos.tsx
import { useState } from 'react'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Table } from '../components/Table/Table'
import { TextAreaField } from '../components/InputField/InputField'
import { backendErrorMessage, backendGet, backendPost } from '../lib/backendClient'
import { useBackendResource } from '../lib/useBackendResource'

type PendingUpload = {
  id: string
  fileName: string
  sizeMb: number | null
  durationSeconds: number
  createdAt: string
  uploadedBy: { id: string; name: string | null; email: string }
  lesson: {
    id: string
    title: string
    module: { course: { id: string; title: string } }
  }
}

const NO_UPLOADS: PendingUpload[] = []

function minutes(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * طابور مراجعة المقاطع المرفوعة عبر المنصة.
 *
 * الرفض هنا **يحذف الملف نهائياً** من مكتبة Bunny، وهذا مقصود: الملف المرفوض
 * يبقى يُدفَع عنه ما دام موجوداً. لذلك يطلب سبباً مكتوباً — وهو نفسه ما يصل
 * المرشد، فيعرف ما يصلحه بدل أن يعيد الرفع على عمياء.
 */
export function AdminLessonVideos() {
  const pending = useBackendResource<PendingUpload[]>({
    path: '/lesson-videos/admin/pending',
    initial: NO_UPLOADS,
    isEmpty: (value) => value.length === 0,
    errorMessage: 'تعذّر جلب المقاطع المنتظرة.',
  })
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function preview(id: string) {
    setError(null)
    try {
      const { url } = await backendGet<{ url: string }>(
        `/lesson-videos/admin/${id}/preview`,
      )
      setPreviewUrl(url)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تجهيز المعاينة.'))
    }
  }

  async function approve(id: string) {
    setBusyId(id)
    setError(null)
    try {
      await backendPost(`/lesson-videos/admin/${id}/approve`, {})
      setPreviewUrl(null)
      pending.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر اعتماد المقطع.'))
    } finally {
      setBusyId(null)
    }
  }

  async function reject(id: string) {
    if (note.trim().length < 3) {
      setError('اكتب سبب الرفض — يصل المرشد نصّاً كما كتبته.')
      return
    }
    setBusyId(id)
    setError(null)
    try {
      await backendPost(`/lesson-videos/admin/${id}/reject`, { note: note.trim() })
      setRejecting(null)
      setNote('')
      setPreviewUrl(null)
      pending.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر رفض المقطع.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Container>
      <PageHeader
        title="مقاطع بانتظار المراجعة"
        subtitle="مقاطع رفعها المرشدون عبر المنصة بدل يوتيوب. لا تظهر لأي طالب قبل اعتمادك."
      />

      {error ? (
        <p className="etra-small" role="alert" style={{ fontWeight: 700, marginBottom: 12 }}>
          {error}
        </p>
      ) : null}

      {previewUrl ? (
        <Card style={{ marginBottom: 16 }}>
          <iframe
            src={previewUrl}
            title="معاينة المقطع"
            style={{ width: '100%', aspectRatio: '16 / 9', border: 0 }}
            allow="encrypted-media; fullscreen"
            allowFullScreen
          />
        </Card>
      ) : null}

      <DashboardResourceState state={pending} emptyMessage="لا مقاطع تنتظر المراجعة.">
        <Table>
          <thead>
            <tr>
              <th>المعسكر</th>
              <th>الدرس</th>
              <th>المرشد</th>
              <th>الحجم</th>
              <th>المدة</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {pending.data.map((upload) => (
              <tr key={upload.id}>
                <td>{upload.lesson.module.course.title}</td>
                <td>{upload.lesson.title}</td>
                <td>{upload.uploadedBy.name ?? upload.uploadedBy.email}</td>
                <td>{upload.sizeMb ? `${upload.sizeMb} م.ب` : '—'}</td>
                <td>{minutes(upload.durationSeconds)}</td>
                <td style={{ display: 'flex', gap: 8 }}>
                  <Button variant="ghost" onClick={() => void preview(upload.id)}>
                    معاينة
                  </Button>
                  <Button
                    variant="primary"
                    disabled={busyId === upload.id}
                    onClick={() => void approve(upload.id)}
                  >
                    اعتماد
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busyId === upload.id}
                    onClick={() => {
                      setRejecting(upload.id)
                      setNote('')
                    }}
                  >
                    رفض
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </DashboardResourceState>

      {rejecting ? (
        <Card style={{ marginTop: 16, display: 'grid', gap: 12 }}>
          <p className="etra-small" style={{ fontWeight: 700 }}>
            الرفض يحذف الملف نهائياً من مكتبة الفيديو، ولا يمكن التراجع عنه.
          </p>
          <TextAreaField
            id="reject-note"
            label="سبب الرفض (يصل المرشد)"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button
              variant="primary"
              disabled={busyId === rejecting}
              onClick={() => void reject(rejecting)}
            >
              تأكيد الرفض والحذف
            </Button>
            <Button variant="ghost" onClick={() => setRejecting(null)}>
              إلغاء
            </Button>
          </div>
        </Card>
      ) : null}
    </Container>
  )
}
```

⚠️ تحقّق من توقيعَي `DashboardResourceState` و`TextAreaField` في `adminStudentVerification.tsx` قبل الكتابة وعدّل الاستدعاء إن اختلفا — الاختبار `adminStudentVerificationForm.spec.ts:121` يفرض استعمال `useBackendResource` في شاشات الأدمن، وهو مستعمل هنا.

- [ ] **Step 4: صِل المسار والقائمة**

في `AppRoutes.tsx`:

```tsx
import { AdminLessonVideos } from './pages/adminLessonVideos'
// …
          <Route path="lesson-videos" element={<AdminLessonVideos />} />
```

وفي `nav/config.ts` داخل مجموعة «المحتوى» (السطر ~207):

```ts
      { to: "/admin/lesson-videos", label: "مقاطع بانتظار المراجعة", icon: Clapperboard },
```

(استورد `Clapperboard` من `lucide-react` مع بقية الأيقونات.)

- [ ] **Step 5: شغّل الاختبارات**

Run: `npx vitest run apps/web/prototype/`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add apps/web
git commit -m "$(cat <<'EOF'
feat: شاشة مراجعة مقاطع الدروس للأدمن

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: اختبار e2e للمسار الكامل

**Files:**
- Create: `apps/api/test/lesson-videos.e2e.spec.ts`

**Interfaces:**
- Consumes: كل ما سبق، ومساعدات `apps/api/test/e2e-setup.ts` (`applyTestEnv`, `resetTestSchema`, `createTestApp`, `hasTestDatabase`).

- [ ] **Step 1: اكتب الاختبار**

اقرأ `apps/api/test/student-verification.e2e.spec.ts` أولاً ثم اتبع بنيته حرفياً (نفس `beforeAll`/`afterAll`، ونفس طريقة إنشاء المستخدمين والتذاكر). يجب أن يغطّي:

```ts
// المزوّد يُحاكى وحده — لا شبكة خارجية في e2e.
const videoProviderMock = {
  name: 'FAKE',
  getPlaybackUrl: (id: string) => `https://example.test/${id}`,
  createUpload: vi.fn(),
  createTusUpload: vi.fn(async () => ({
    videoId: `video-${randomUUID()}`,
    libraryId: 'lib',
    endpoint: 'https://video.bunnycdn.com/tusupload',
    signature: 'sig',
    expirationTime: 1,
  })),
  getVideo: vi.fn(async () => ({ sizeBytes: 1024, durationSeconds: 60, encoded: true })),
  deleteVideo: vi.fn(async () => {}),
}
```

الحالات المطلوبة:
1. المرشد يطلب تذكرة لدرسٍ في معسكره ⇒ 201 ومعه `uploadId`.
2. يستدعي `/complete` ⇒ الرفعة `PENDING` بحجمها من المزوّد، و`Lesson.bunnyVideoId` **ما زال فارغاً**.
3. الطالب المسجَّل يقرأ هيكل المعسكر ⇒ الدرس ظاهر و`_count.videoUploads === 1`.
4. مرشد آخر يطلب تذكرة لنفس الدرس ⇒ 403.
5. الأدمن يقرأ `/lesson-videos/admin/pending` ⇒ فيه الرفعة، ثم `approve` ⇒ 200.
6. بعد الاعتماد: `Lesson.bunnyVideoId` صار معرّف المقطع، و`_count.videoUploads === 0`.
7. مسار الرفض: رفعة ثانية ⇒ `reject` بسبب ⇒ `deleteVideo` نُودي، والحالة `REJECTED`، و`Lesson.bunnyVideoId` لم يتغيّر.
8. **انحدار أمني**: `PATCH /content/lessons/:id` بجسم `{ bunnyVideoId: 'مهرَّب' }` ⇒ الدرس لا يتغيّر معرّفه.

- [ ] **Step 2: شغّل العنقود الرمّي ثم الاختبار**

```powershell
$bin = "C:\Program Files\PostgreSQL\18\bin"
& "$bin\pg_ctl.exe" -D $data -o "-p 55432 -c listen_addresses=127.0.0.1" -l "$data\server.log" start
```

Run:
```bash
TEST_DATABASE_URL='postgresql://postgres@127.0.0.1:55432/etra_test' \
PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION='نعم أوافق' \
  npx vitest run apps/api/test/lesson-videos.e2e.spec.ts
```
Expected: PASS (٨ حالات)

- [ ] **Step 3: شغّل الحزمة كاملة للتأكّد من عدم الانحدار**

Run: `npx vitest run` (مع `TEST_DATABASE_URL` نفسه)
Expected: PASS — ولا سيّما `learning-flow.e2e.spec.ts` و`admin-rbac.e2e.spec.ts`.

- [ ] **Step 4: Commit**

```bash
git add apps/api/test/lesson-videos.e2e.spec.ts
git commit -m "$(cat <<'EOF'
test: e2e لرفع مقاطع الدروس واعتمادها ورفضها

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

## ما بعد التنفيذ (خطوات تشغيلية، لا كود)

- `BUNNY_STREAM_LIBRARY_ID` و`BUNNY_STREAM_API_KEY` مضبوطان في الإنتاج (موجودان في `.env.production.example` أصلاً).
- تفعيل Token Authentication في لوحة Bunny وضبط `BUNNY_STREAM_TOKEN_KEY` — بدونه روابط المعاينة والتشغيل خام تعمل للأبد لمن نسخها (`bunny.provider.ts:37`).
- مراجعة `video.maxUploadMb` و`video.mentorQuota` من لوحة الإعدادات بعد أول أسبوع.
