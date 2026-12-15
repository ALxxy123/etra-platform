import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { VIDEO_OBJECT_STORE, type VideoObjectStore } from '../storage/video-object-store';
import { videoEvent } from '../video-events';
import { ffmpegBinaries, ffmpegVersion, type FfmpegBinaries } from './ffmpeg';
import {
  claimNextJob,
  completeJob,
  failJob,
  LEASE_RENEW_MS,
  releaseJob,
  renewLease,
  reportProgress,
  type ClaimedJob,
} from './job-queue';
import { DEFAULT_TIMEOUT_FACTOR, VideoJobError } from './ladder';
import { transcodeUpload } from './transcode';

const POLL_MS = 5_000;
const HEARTBEAT_MS = 30_000;

export interface WorkerSettings {
  concurrency: number;
  maxAttempts: number;
  timeoutMs: number;
  timeoutFactor: number;
  preset: string;
  threads: number;
  tmpRoot?: string;
  version: string;
}

export function workerSettings(env: Record<string, string | undefined>, version: string): WorkerSettings {
  const int = (key: string, fallback: number, min: number, max: number) => {
    const parsed = Number(env[key]);
    return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
  };
  const decimal = (key: string, fallback: number, min: number, max: number) => {
    const parsed = Number(env[key]);
    return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
  };
  const presets = new Set(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium']);
  const preset = env.VIDEO_FFMPEG_PRESET?.trim() ?? '';
  return {
    concurrency: int('VIDEO_WORKER_CONCURRENCY', 1, 1, 4),
    maxAttempts: int('VIDEO_WORKER_MAX_ATTEMPTS', 3, 1, 10),
    timeoutMs: int('VIDEO_WORKER_JOB_TIMEOUT_MINUTES', 120, 5, 360) * 60_000,
    timeoutFactor: decimal('VIDEO_WORKER_TIMEOUT_FACTOR', DEFAULT_TIMEOUT_FACTOR, 0.5, 10),
    preset: presets.has(preset) ? preset : 'veryfast',
    threads: int('VIDEO_FFMPEG_THREADS', 0, 0, 32),
    tmpRoot: env.VIDEO_WORKER_TMP_DIR?.trim() || undefined,
    version,
  };
}

export const WORKER_SETTINGS = Symbol('WORKER_SETTINGS');

/**
 * عامل الترميز — عملية مستقلة عن الـAPI (`dist/video-worker.js`).
 *
 * الترميز يأكل المعالج والذاكرة لدقائق؛ داخل حاوية الـAPI كان سيبطئ كل طالب
 * يفتح صفحة بينما يُرمَّز مقطع. هنا يعيش في حاويته بحدوده، وتعطّله لا يمسّ
 * الـAPI: الرفعات تنتظر في الطابور وتُسحب حين يعود.
 */
@Injectable()
export class VideoWorkerService implements OnApplicationShutdown {
  private readonly logger = new Logger(VideoWorkerService.name);
  readonly workerId = `${hostname()}-${process.pid}-${randomBytes(3).toString('hex')}`;
  private readonly bins: FfmpegBinaries = ffmpegBinaries(process.env);
  private running = false;
  private readonly active = new Map<string, { job: ClaimedJob; abort: AbortController }>();
  private loopDone: Promise<void> | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private wake: (() => void) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(VIDEO_OBJECT_STORE) private readonly store: VideoObjectStore,
    @Inject(WORKER_SETTINGS) private readonly settings: WorkerSettings,
  ) {}

  async start(): Promise<void> {
    if (!this.store.isConfigured) {
      throw new Error('عامل الترميز يحتاج VIDEO_S3_* — لا حاوية ليقرأ منها أو يكتب إليها');
    }
    const version = await ffmpegVersion(this.bins);
    if (!version) throw new Error(`FFmpeg غير متاح (${this.bins.ffmpeg})`);
    await this.store.ping();
    this.running = true;
    await this.heartbeat(version);
    this.heartbeatTimer = setInterval(() => void this.heartbeat(version), HEARTBEAT_MS);
    videoEvent(this.logger, 'worker.started', {
      workerId: this.workerId,
      ffmpeg: version,
      concurrency: this.settings.concurrency,
    });
    this.loopDone = this.loop();
  }

  private async heartbeat(ffmpeg: string): Promise<void> {
    try {
      await this.prisma.videoWorkerHeartbeat.upsert({
        where: { workerId: this.workerId },
        create: {
          workerId: this.workerId,
          version: this.settings.version,
          ffmpegVersion: ffmpeg.slice(0, 120),
          activeJobs: this.active.size,
        },
        update: { lastSeenAt: new Date(), activeJobs: this.active.size },
      });
    } catch (error) {
      this.logger.warn(`تعذّر تسجيل النبض: ${(error as Error).message}`);
    }
  }

  private async loop(): Promise<void> {
    while (this.running) {
      let claimed: ClaimedJob | null = null;
      if (this.active.size < this.settings.concurrency) {
        try {
          claimed = await claimNextJob(this.prisma, this.workerId);
        } catch (error) {
          this.logger.error(`تعذّر سحب مهمة: ${(error as Error).message}`);
        }
      }
      if (claimed) {
        void this.runJob(claimed);
        continue;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, POLL_MS);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
  }

  private async runJob(job: ClaimedJob): Promise<void> {
    const abort = new AbortController();
    this.active.set(job.id, { job, abort });
    const startedAt = Date.now();
    let lost = false;
    const renew = setInterval(() => {
      void renewLease(this.prisma, job.id, this.workerId, job.attempt).then((ok) => {
        if (!ok && !abort.signal.aborted) {
          // سُحبت المهمة (رُفض المقطع أو أُلغي، أو أخذها عاملٌ آخر).
          lost = true;
          abort.abort();
        }
      }).catch(() => {
        lost = true;
        abort.abort();
        videoEvent(this.logger, 'processing.lease_error', { uploadId: job.id });
      });
    }, LEASE_RENEW_MS);
    videoEvent(this.logger, 'processing.started', { uploadId: job.id, attempt: job.attempt });

    try {
      if (job.attempt > this.settings.maxAttempts) {
        throw new VideoJobError('MAX_ATTEMPTS', 'تجاوزت المهمة عدد المحاولات المسموح', true);
      }
      if (!job.originalKey) throw new VideoJobError('NO_SOURCE', 'لا ملف أصلي للمقطع', true);
      const result = await transcodeUpload({
        store: this.store,
        bins: this.bins,
        uploadId: job.id,
        originalKey: job.originalKey,
        attempt: job.attempt,
        tmpRoot: this.settings.tmpRoot,
        preset: this.settings.preset,
        threads: this.settings.threads,
        timeoutMs: this.settings.timeoutMs,
        timeoutFactor: this.settings.timeoutFactor,
        signal: abort.signal,
        onProgress: (percent) => {
          void reportProgress(this.prisma, job.id, this.workerId, percent, job.attempt).catch(() => {
            videoEvent(this.logger, 'processing.progress_error', { uploadId: job.id });
          });
        },
      });
      const saved = await completeJob(
        this.prisma,
        job,
        this.workerId,
        {
          durationSeconds: result.probe.durationSeconds,
          renditions: result.renditions as unknown as Prisma.InputJsonValue,
          sourceMeta: result.probe as unknown as Prisma.InputJsonValue,
          manifestKey: result.manifestKey,
          thumbnailKey: result.thumbnailKey,
          outputSizeMb: Math.ceil(result.outputBytes / (1024 * 1024)),
        },
        startedAt,
      );
      if (!saved) {
        await this.store.deletePrefix(result.outputPrefix).catch(() => 0);
        videoEvent(this.logger, 'processing.lost', { uploadId: job.id, attempt: job.attempt });
        return;
      }
      // مخرجات المحاولات السابقة لم تعد تُقرأ.
      for (let previous = 1; previous < job.attempt; previous += 1) {
        await this.store.deletePrefix(`videos/${job.id}/hls/a${previous}/`).catch(() => 0);
      }
      videoEvent(this.logger, 'processing.ready', {
        uploadId: job.id,
        attempt: job.attempt,
        ms: Date.now() - startedAt,
        renditions: result.renditions.map((r) => r.name).join(','),
        outputMb: Math.ceil(result.outputBytes / (1024 * 1024)),
      });
    } catch (error) {
      // مخرجاتٌ رُفع بعضها ثم فشلت المحاولة (أو رُفض المقطع أثناءها) لا تُقرأ أبداً:
      // بادئة المحاولة حتمية فتُحذف هنا، وإلا بقيت مدفوعة تحت سجلٍّ موجود لا يكنسه أحد.
      await this.store.deletePrefix(`videos/${job.id}/hls/a${job.attempt}/`).catch(() => 0);
      if (abort.signal.aborted && !lost && !this.running) {
        await releaseJob(this.prisma, job, this.workerId).catch(() => undefined);
        videoEvent(this.logger, 'processing.released', { uploadId: job.id, attempt: job.attempt });
        return;
      }
      const failure =
        error instanceof VideoJobError
          ? error
          : new VideoJobError('INTERNAL', (error as Error)?.message ?? String(error), false);
      const outcome = await failJob(
        this.prisma,
        job,
        this.workerId,
        { code: failure.code, message: failure.message, permanent: failure.permanent },
        this.settings.maxAttempts,
        startedAt,
      ).catch(() => 'lost' as const);
      videoEvent(this.logger, 'processing.failed', {
        uploadId: job.id,
        attempt: job.attempt,
        code: failure.code,
        outcome,
        ms: Date.now() - startedAt,
      });
    } finally {
      clearInterval(renew);
      this.active.delete(job.id);
      this.wake?.();
    }
  }

  async onApplicationShutdown(): Promise<void> {
    this.running = false;
    this.wake?.();
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    for (const { abort } of this.active.values()) abort.abort();
    // ننتظر إعادة المهام إلى الطابور قبل أن تُغلق القاعدة.
    const deadline = Date.now() + 20_000;
    while (this.active.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    await this.loopDone?.catch(() => undefined);
    await this.prisma.videoWorkerHeartbeat
      .delete({ where: { workerId: this.workerId } })
      .catch(() => undefined);
    videoEvent(this.logger, 'worker.stopped', { workerId: this.workerId });
  }
}
