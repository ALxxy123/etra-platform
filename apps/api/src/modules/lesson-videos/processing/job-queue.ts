import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma/prisma.service';

/**
 * طابور الترميز في PostgreSQL نفسه — لا Redis ولا خدمة إضافية.
 *
 * المهمة هي سجلّ الرفعة: `processingStatus` حالتها، و`leaseOwner`/`leaseExpiresAt`
 * عقد إيجارٍ يجدّده العامل كل دقيقة. السحب `FOR UPDATE SKIP LOCKED`: عاملان
 * متزامنان لا يسحبان المهمة نفسها، وعاملٌ مات في منتصفها تنتهي إجارته فتعود
 * للطابور وحدها — بلا جدولة يدوية بعد إعادة التشغيل.
 */
export const LEASE_SECONDS = 10 * 60;
export const LEASE_RENEW_MS = 60_000;
/** انتظار ما بين المحاولات: دقيقة ثم خمس ثم عشرون. */
export const BACKOFF_SECONDS = [60, 5 * 60, 20 * 60, 60 * 60];

export interface ClaimedJob {
  id: string;
  originalKey: string;
  attempt: number;
}

type Db = Pick<PrismaService, '$queryRaw' | '$transaction' | 'lessonVideoUpload' | 'videoProcessingAttempt'>;

/**
 * `TIMESTAMP(3)` في Prisma ساذجٌ بتوقيت UTC، و`now()` يتبع منطقة الجلسة. على
 * قاعدةٍ بتوقيت الرياض كانت مهلة إعادةٍ بعد دقيقة تبدو متأخّرة ثلاث ساعات فتُسحب
 * فوراً — لذلك كل `now()` هنا `AT TIME ZONE 'UTC'` (اختبار `video-queue.db.spec.ts`).
 */
export async function claimNextJob(db: Db, workerId: string): Promise<ClaimedJob | null> {
  const rows = await db.$queryRaw<{ id: string; originalKey: string | null; processingAttempts: number }[]>`
    UPDATE lesson_video_uploads
       SET "processingStatus" = 'PROCESSING',
           "leaseOwner" = ${workerId},
           "leaseExpiresAt" = (now() AT TIME ZONE 'UTC') + make_interval(secs => ${LEASE_SECONDS}),
           "processingAttempts" = "processingAttempts" + 1,
           "processingStartedAt" = (now() AT TIME ZONE 'UTC'),
           "processingProgress" = 0,
           "updatedAt" = (now() AT TIME ZONE 'UTC')
     WHERE id = (
       SELECT id FROM lesson_video_uploads
        WHERE provider = 'CRANL'
          AND status = 'PENDING'
          AND (
            ("processingStatus" = 'QUEUED' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= (now() AT TIME ZONE 'UTC')))
            OR ("processingStatus" = 'PROCESSING' AND "leaseExpiresAt" < (now() AT TIME ZONE 'UTC'))
          )
        ORDER BY "nextAttemptAt" ASC NULLS FIRST, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
  RETURNING id, "originalKey", "processingAttempts"`;
  const row = rows[0];
  if (!row) return null;

  // محاولة سابقة على السجلّ نفسه ما زالت «RUNNING» = عاملٌ مات أو انتهت إجارته.
  await db.videoProcessingAttempt.updateMany({
    where: { uploadId: row.id, outcome: 'RUNNING' },
    data: { outcome: 'ABANDONED', finishedAt: new Date(), errorCode: 'LEASE_EXPIRED' },
  });
  await db.videoProcessingAttempt.create({
    data: { uploadId: row.id, attempt: row.processingAttempts, workerId },
  });
  return { id: row.id, originalKey: row.originalKey ?? '', attempt: row.processingAttempts };
}

/** يجدّد الإجارة؛ `false` = لم تعد المهمة لهذا العامل (سُحبت أو أُلغيت). */
export async function renewLease(db: Db, jobId: string, workerId: string, attempt?: number): Promise<boolean> {
  const result = await db.lessonVideoUpload.updateMany({
    where: { id: jobId, leaseOwner: workerId, processingStatus: 'PROCESSING', status: 'PENDING', processingAttempts: attempt },
    data: { leaseExpiresAt: new Date(Date.now() + LEASE_SECONDS * 1000) },
  });
  return result.count === 1;
}

export async function reportProgress(db: Db, jobId: string, workerId: string, percent: number, attempt?: number) {
  await db.lessonVideoUpload.updateMany({
    where: { id: jobId, leaseOwner: workerId, processingStatus: 'PROCESSING', status: 'PENDING', processingAttempts: attempt },
    data: { processingProgress: percent },
  });
}

export interface JobSuccess {
  durationSeconds: number;
  renditions: Prisma.InputJsonValue;
  sourceMeta: Prisma.InputJsonValue;
  manifestKey: string;
  thumbnailKey: string | null;
  outputSizeMb: number;
}

/**
 * يقيّد النجاح — **بشرط الإجارة**. عاملٌ فقد إجارته (تأخّر حتى سحبها غيره)
 * لا يكتب فوق نتيجة العامل الآخر؛ يُعاد `false` فيحذف مخرجاته.
 */
export async function completeJob(
  db: Db,
  job: ClaimedJob,
  workerId: string,
  result: JobSuccess,
  startedAt: number,
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const updated = await tx.lessonVideoUpload.updateMany({
      where: { id: job.id, leaseOwner: workerId, processingStatus: 'PROCESSING', status: 'PENDING', processingAttempts: job.attempt },
      data: {
        processingStatus: 'READY',
        processingProgress: 100,
        processingCompletedAt: new Date(),
        processingErrorCode: null,
        processingError: null,
        playbackFormat: 'hls',
        manifestKey: result.manifestKey,
        thumbnailKey: result.thumbnailKey,
        renditions: result.renditions,
        sourceMeta: result.sourceMeta,
        outputSizeMb: result.outputSizeMb,
        durationSeconds: Math.round(result.durationSeconds),
        leaseOwner: null,
        leaseExpiresAt: null,
        nextAttemptAt: null,
        processingNotifiedAt: null,
      },
    });
    if (updated.count !== 1) return false;
    await tx.videoProcessingAttempt.updateMany({
      where: { uploadId: job.id, attempt: job.attempt, workerId, outcome: 'RUNNING' },
      data: { outcome: 'SUCCEEDED', finishedAt: new Date(), durationMs: Date.now() - startedAt },
    });
    return true;
  });
}

export interface JobFailure {
  code: string;
  message: string;
  permanent: boolean;
}

/** رسالة العطل كما تُحفظ: بلا روابط (قد تحمل توقيعاً) وبطول محدود. */
export function sanitizeError(message: string): string {
  return message.replace(/https?:\/\/\S+/g, '[url]').slice(0, 500);
}

export async function failJob(
  db: Db,
  job: ClaimedJob,
  workerId: string,
  failure: JobFailure,
  maxAttempts: number,
  startedAt: number,
): Promise<'retry' | 'failed' | 'lost'> {
  const final = failure.permanent || job.attempt >= maxAttempts;
  const delay = BACKOFF_SECONDS[Math.min(job.attempt - 1, BACKOFF_SECONDS.length - 1)]!;
  const message = sanitizeError(failure.message);
  return db.$transaction(async (tx) => {
    const updated = await tx.lessonVideoUpload.updateMany({
      where: { id: job.id, leaseOwner: workerId, processingStatus: 'PROCESSING', status: 'PENDING', processingAttempts: job.attempt },
      data: {
        processingStatus: final ? 'FAILED' : 'QUEUED',
        processingErrorCode: failure.code,
        processingError: message,
        nextAttemptAt: final ? null : new Date(Date.now() + delay * 1000),
        leaseOwner: null,
        leaseExpiresAt: null,
        processingNotifiedAt: final ? null : undefined,
      },
    });
    await tx.videoProcessingAttempt.updateMany({
      where: { uploadId: job.id, attempt: job.attempt, workerId, outcome: 'RUNNING' },
      data: {
        outcome: 'FAILED',
        errorCode: failure.code,
        errorMessage: message,
        finishedAt: new Date(),
        durationMs: Date.now() - startedAt,
      },
    });
    if (updated.count !== 1) return 'lost';
    return final ? 'failed' : 'retry';
  });
}

/**
 * إيقاف العامل (نشر جديد، SIGTERM) ليس عطلاً في المقطع: تعود المهمة للطابور
 * فوراً ولا تُحسب عليها محاولة.
 */
export async function releaseJob(db: Db, job: ClaimedJob, workerId: string): Promise<void> {
  await db.$transaction([
    db.lessonVideoUpload.updateMany({
      where: { id: job.id, leaseOwner: workerId, processingStatus: 'PROCESSING', status: 'PENDING', processingAttempts: job.attempt },
      data: {
        processingStatus: 'QUEUED',
        processingAttempts: { decrement: 1 },
        leaseOwner: null,
        leaseExpiresAt: null,
        nextAttemptAt: new Date(),
      },
    }),
    db.videoProcessingAttempt.updateMany({
      where: { uploadId: job.id, attempt: job.attempt, workerId, outcome: 'RUNNING' },
      data: { outcome: 'ABANDONED', errorCode: 'WORKER_STOPPED', finishedAt: new Date() },
    }),
  ]);
}
