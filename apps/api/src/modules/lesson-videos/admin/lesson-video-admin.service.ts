import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  VIDEO_PROVIDER,
  type IVideoProvider,
} from '../../storage/providers/video-provider.interface';
import { VIDEO_OBJECT_STORE, type VideoObjectStore } from '../storage/video-object-store';
import { processingMode, uploadProvider } from '../video-config';
import { videoCounters } from '../video-events';
import { buildCourseVideoOverview } from './course-video-overview';

const PAGE_SIZE = 50;
/** عاملٌ لم ينبض منذ دقيقة ونصف يُعدّ متوقّفاً (النبض كل ٣٠ ثانية). */
const WORKER_STALE_MS = 90_000;
const PING_CACHE_MS = 60_000;

/**
 * لوحة الأدمن للمقاطع: القائمة الكاملة والإحصاءات والجاهزية.
 *
 * كل رقم هنا من القاعدة لا من ذاكرة نسخةٍ بعينها، عدا `sinceBoot` (عدّادات
 * الأحداث منذ إقلاع هذه النسخة) — مسمّاة بذلك صراحةً كي لا تُقرأ مقياساً دائماً.
 */
@Injectable()
export class LessonVideoAdminService {
  private ping: { at: number; ok: boolean; error: string | null } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_OBJECT_STORE) private readonly store: VideoObjectStore,
    @Inject(VIDEO_PROVIDER) private readonly bunny: IVideoProvider,
  ) {}

  async list(filter: {
    status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REPLACED';
    provider?: 'BUNNY' | 'CRANL';
    processing?: 'UPLOADING' | 'UPLOADED' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';
    page: number;
  }) {
    const where: Prisma.LessonVideoUploadWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.provider ? { provider: filter.provider } : {}),
      ...(filter.processing ? { processingStatus: filter.processing } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.lessonVideoUpload.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (filter.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          provider: true,
          fileName: true,
          status: true,
          reviewNote: true,
          sizeMb: true,
          outputSizeMb: true,
          durationSeconds: true,
          processingStatus: true,
          processingProgress: true,
          processingAttempts: true,
          processingErrorCode: true,
          processingError: true,
          renditions: true,
          purgedAt: true,
          createdAt: true,
          processingCompletedAt: true,
          uploadedBy: { select: { id: true, fullName: true, email: true } },
          lesson: {
            select: {
              id: true,
              title: true,
              module: { select: { course: { select: { id: true, title: true } } } },
            },
          },
          _count: { select: { subtitles: true } },
        },
      }),
      this.prisma.lessonVideoUpload.count({ where }),
    ]);
    return { rows, total, page: filter.page, pageSize: PAGE_SIZE };
  }

  /**
   * مقاطع دروس معسكرٍ واحد — شاشة «الرفع نيابةً عن المرشد».
   *
   * الأدمن يرفع عبر المسارات نفسها التي يرفع بها المرشد (`ensureCanManageCourse`
   * يسمح له بكل معسكر، ورفعته تُعتمد ذاتياً). ما ينقصه نظرةٌ على المعسكر كله:
   * أي درسٍ بلا مقطع، ومن رفع الحالي، وهل للمرشد رفعةٌ تنتظر مراجعته — كي لا
   * يرفع فوق مقطعٍ ينتظر بدل أن يعتمده.
   */
  async courseLessons(courseId: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, deletedAt: null },
      select: {
        id: true,
        title: true,
        kind: true,
        mentor: { select: { id: true, fullName: true, email: true } },
        modules: {
          where: { deletedAt: null },
          orderBy: { order: 'asc' },
          select: {
            id: true,
            title: true,
            order: true,
            lessons: {
              where: { deletedAt: null },
              orderBy: { order: 'asc' },
              select: {
                id: true,
                title: true,
                type: true,
                order: true,
                videoUrl: true,
                bunnyVideoId: true,
                videoUploadId: true,
              },
            },
          },
        },
      },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود');

    const lessons = course.modules.flatMap((m) => m.lessons);
    const lessonIds = lessons.map((l) => l.id);
    const activeIds = lessons.flatMap((l) => (l.videoUploadId ? [l.videoUploadId] : []));
    const bunnyIds = lessons.flatMap((l) => (l.bunnyVideoId ? [l.bunnyVideoId] : []));
    const uploads = lessonIds.length
      ? await this.prisma.lessonVideoUpload.findMany({
          where: {
            OR: [
              { lessonId: { in: lessonIds }, status: 'PENDING' },
              ...(activeIds.length ? [{ id: { in: activeIds } }] : []),
              ...(bunnyIds.length
                ? [{ bunnyVideoId: { in: bunnyIds }, status: 'APPROVED' as const }]
                : []),
            ],
          },
          select: {
            id: true,
            lessonId: true,
            provider: true,
            fileName: true,
            status: true,
            bunnyVideoId: true,
            sizeMb: true,
            processingStatus: true,
            processingProgress: true,
            reviewedAt: true,
            createdAt: true,
            uploadedBy: { select: { id: true, fullName: true, email: true, role: true } },
          },
        })
      : [];

    return {
      course: {
        id: course.id,
        title: course.title,
        kind: course.kind,
        mentor: course.mentor
          ? { id: course.mentor.id, name: course.mentor.fullName?.trim() || course.mentor.email }
          : null,
      },
      ...buildCourseVideoOverview(course.modules, uploads),
    };
  }

  async stats() {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const [byStatus, byProcessing, storage, attempts, durations, uploads30d, cleanupFailures, oldestQueued, stuck] =
      await Promise.all([
        this.prisma.lessonVideoUpload.groupBy({
          by: ['provider', 'status'],
          _count: { _all: true },
        }),
        this.prisma.lessonVideoUpload.groupBy({
          by: ['processingStatus'],
          where: { provider: 'CRANL', status: 'PENDING' },
          _count: { _all: true },
        }),
        this.prisma.lessonVideoUpload.aggregate({
          where: { provider: 'CRANL', purgedAt: null, status: { in: ['PENDING', 'APPROVED'] } },
          _sum: { sizeMb: true, outputSizeMb: true },
          _count: { _all: true },
        }),
        this.prisma.videoProcessingAttempt.groupBy({
          by: ['outcome'],
          where: { startedAt: { gte: since } },
          _count: { _all: true },
        }),
        this.prisma.$queryRaw<{ avg_ms: number | null; p95_ms: number | null }[]>`
          SELECT avg("durationMs")::float AS avg_ms,
                 percentile_cont(0.95) WITHIN GROUP (ORDER BY "durationMs")::float AS p95_ms
            FROM video_processing_attempts
           WHERE outcome = 'SUCCEEDED' AND "startedAt" >= ${since.toISOString()}::timestamp`,
        this.prisma.$queryRaw<{ created: number; completed: number; cancelled: number; expired: number }[]>`
          SELECT count(*)::int AS created,
                 count(*) FILTER (WHERE "sizeMb" IS NOT NULL)::int AS completed,
                 count(*) FILTER (WHERE "reviewNote" = 'أُلغيت الرفعة قبل المراجعة.')::int AS cancelled,
                 count(*) FILTER (WHERE "reviewNote" = 'انتهت مهلة الرفع دون تأكيد.')::int AS expired
            FROM lesson_video_uploads
           WHERE provider = 'CRANL' AND "createdAt" >= ${since.toISOString()}::timestamp`,
        this.prisma.lessonVideoUpload.count({
          where: {
            purgedAt: null,
            status: { in: ['REJECTED', 'REPLACED'] },
            updatedAt: { lt: new Date(Date.now() - 3_600_000) },
            cleanupRetryAt: { lt: new Date('9000-01-01') },
          },
        }),
        this.prisma.lessonVideoUpload.findFirst({
          where: { provider: 'CRANL', status: 'PENDING', processingStatus: 'QUEUED' },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true },
        }),
        this.prisma.lessonVideoUpload.count({
          where: {
            provider: 'CRANL',
            processingStatus: 'PROCESSING',
            leaseExpiresAt: { lt: new Date() },
          },
        }),
      ]);

    const outcome = (name: string) => attempts.find((a) => a.outcome === name)?._count._all ?? 0;
    const finished = outcome('SUCCEEDED') + outcome('FAILED');
    const funnel = uploads30d[0] ?? { created: 0, completed: 0, cancelled: 0, expired: 0 };
    return {
      byStatus: byStatus.map((row) => ({ provider: row.provider, status: row.status, count: row._count._all })),
      processing: Object.fromEntries(
        byProcessing.map((row) => [row.processingStatus ?? 'NONE', row._count._all]),
      ),
      storage: {
        videos: storage._count._all,
        originalsMb: storage._sum.sizeMb ?? 0,
        renditionsMb: storage._sum.outputSizeMb ?? 0,
      },
      last30Days: {
        uploadsCreated: funnel.created,
        uploadsCompleted: funnel.completed,
        uploadsCancelled: funnel.cancelled,
        uploadsExpired: funnel.expired,
        uploadSuccessRate: funnel.created ? funnel.completed / funnel.created : null,
        attempts: {
          succeeded: outcome('SUCCEEDED'),
          failed: outcome('FAILED'),
          abandoned: outcome('ABANDONED'),
        },
        transcodeFailureRate: finished ? outcome('FAILED') / finished : null,
        avgProcessingMs: durations[0]?.avg_ms ?? null,
        p95ProcessingMs: durations[0]?.p95_ms ?? null,
      },
      queue: {
        depth: byProcessing.find((row) => row.processingStatus === 'QUEUED')?._count._all ?? 0,
        oldestQueuedAt: oldestQueued?.createdAt ?? null,
        stuck,
      },
      cleanupFailures,
      sinceBoot: videoCounters(),
    };
  }

  /** جاهزية منظومة المقاطع — مستقلة عن `/health` العام: تعطّل العامل لا يُسقط الـAPI. */
  async health() {
    const workers = await this.prisma.videoWorkerHeartbeat.findMany({
      orderBy: { lastSeenAt: 'desc' },
    });
    const now = Date.now();
    const live = workers.filter((w) => now - w.lastSeenAt.getTime() < WORKER_STALE_MS);
    return {
      uploadProvider: uploadProvider(process.env),
      processingMode: processingMode(process.env),
      storage: await this.storageStatus(),
      bunny: { configured: this.bunny.isConfigured },
      workers: {
        online: live.length,
        items: workers.map((w) => ({
          workerId: w.workerId,
          version: w.version,
          ffmpegVersion: w.ffmpegVersion,
          activeJobs: w.activeJobs,
          lastSeenAt: w.lastSeenAt,
          online: now - w.lastSeenAt.getTime() < WORKER_STALE_MS,
        })),
      },
    };
  }

  private async storageStatus() {
    if (!this.store.isConfigured) return { configured: false, reachable: false, error: null };
    if (!this.ping || Date.now() - this.ping.at > PING_CACHE_MS) {
      try {
        await this.store.ping();
        this.ping = { at: Date.now(), ok: true, error: null };
      } catch (error) {
        // اسم الخطأ وحده — رسالة S3 قد تحمل عنوان الحاوية أو معرّف الطلب.
        this.ping = { at: Date.now(), ok: false, error: (error as Error)?.name ?? 'Error' };
      }
    }
    return { configured: true, reachable: this.ping.ok, error: this.ping.error };
  }
}
