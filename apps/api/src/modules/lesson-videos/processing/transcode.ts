import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix, relative, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { VideoObjectStore } from '../storage/video-object-store';
import { variantFiles } from '../playback/hls-playlist';
import { assertSucceeded, probeFile, runProcess, type FfmpegBinaries } from './ffmpeg';
import {
  buildThumbnailArgs,
  buildTranscodeArgs,
  computeLadder,
  processingBudgetMs,
  thumbnailSeek,
  VideoJobError,
  type ProbeResult,
} from './ladder';

export interface TranscodeOptions {
  store: VideoObjectStore;
  bins: FfmpegBinaries;
  uploadId: string;
  originalKey: string;
  attempt: number;
  tmpRoot?: string;
  preset: string;
  threads: number;
  /**
   * المهلة الدنيا للمهمة كلها. بعد فحص المقطع تُمدّ بحسب مدته
   * (`processingBudgetMs`)، فلا تُقطع محاضرة طويلة عند حدٍّ ثابت.
   */
  timeoutMs: number;
  /** دقائق معالجة لكل دقيقة من المقطع. الافتراضي `DEFAULT_TIMEOUT_FACTOR` في `ladder.ts`. */
  timeoutFactor?: number;
  signal?: AbortSignal;
  /** نسبة 0–100 كلما تقدّم الترميز */
  onProgress?: (percent: number) => void;
}

export interface ProducedRendition {
  name: string;
  width: number;
  height: number;
  bandwidth: number;
}

export interface TranscodeResult {
  probe: ProbeResult;
  renditions: ProducedRendition[];
  /** بادئة هذه المحاولة: `videos/<id>/hls/a<n>/` */
  outputPrefix: string;
  manifestKey: string;
  thumbnailKey: string | null;
  outputBytes: number;
}

const CONTENT_TYPES: Record<string, string> = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.m4s': 'video/iso.segment',
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
};

const IMMUTABLE = 'private, max-age=31536000, immutable';

/**
 * ترميز مقطعٍ واحد من الأصل في الحاوية إلى HLS في الحاوية.
 *
 * كل شيء على القرص المحلي داخل مجلّد مؤقت يُحذف في `finally` — نجحت المهمة
 * أو فشلت أو أُوقفت. ومخرجات كل محاولة تحت بادئتها (`a<n>`): محاولةٌ فاشلة
 * في المنتصف لا تخلط أجزاءها بأجزاء محاولة ناجحة.
 */
export async function transcodeUpload(options: TranscodeOptions): Promise<TranscodeResult> {
  const work = await mkdtemp(join(options.tmpRoot ?? tmpdir(), 'etra-video-'));
  const deadline = new AbortController();
  const startedAt = Date.now();
  const expire = () => deadline.abort(new VideoJobError('TIMEOUT', 'تجاوزت مهمة المعالجة المهلة المحددة.', false));
  // المهلة الدنيا تحرس التنزيل والفحص؛ بعد الفحص تُستبدل بمهلة على قدر المقطع.
  let budgetMs = options.timeoutMs;
  let timer = setTimeout(expire, budgetMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  try {
    const input = join(work, 'source');
    const outDir = join(work, 'hls');
    await mkdir(outDir, { recursive: true });

    // تنزيل الأصل تدفّقاً: لا يُحمَّل ملف ٢ غيغا في الذاكرة.
    const source = await abortable(options.store.readStream(options.originalKey, signal), signal, (late) => late.destroy());
    await pipeline(source, createWriteStream(input), { signal });
    signal.throwIfAborted();

    const probe = await probeFile(options.bins, input, 120_000, signal);
    const ladder = computeLadder(probe);

    budgetMs = processingBudgetMs(probe.durationSeconds, options.timeoutMs, options.timeoutFactor);
    clearTimeout(timer);
    timer = setTimeout(expire, Math.max(0, startedAt + budgetMs - Date.now()));

    const totalUs = probe.durationSeconds * 1_000_000;
    let lastReported = -1;
    const run = await runProcess(
      options.bins.ffmpeg,
      buildTranscodeArgs({
        input,
        outputDir: outDir.split(sep).join('/'),
        ladder,
        probe,
        preset: options.preset,
        threads: options.threads,
      }),
      {
        timeoutMs: Math.max(1, startedAt + budgetMs - Date.now()),
        signal,
        onStdoutLine: (line) => {
          const match = /^out_time_us=(\d+)/.exec(line);
          if (!match || !options.onProgress) return;
          const percent = Math.min(99, Math.floor((Number(match[1]) / totalUs) * 100));
          if (percent >= lastReported + 5) {
            lastReported = percent;
            options.onProgress(percent);
          }
        },
      },
    );
    assertSucceeded(run, 'الترميز');

    const thumbnail = join(outDir, 'thumb.jpg');
    const thumbRun = await runProcess(
      options.bins.ffmpeg,
      buildThumbnailArgs(input, thumbnail, thumbnailSeek(probe.durationSeconds)),
      { timeoutMs: 120_000, signal },
    );
    // الصورة المصغّرة تجميلٌ: فشلها لا يُسقط مقطعاً سليماً.
    const hasThumbnail = thumbRun.code === 0 && (await exists(thumbnail));

    const renditions = await verifyOutputs(options.bins, outDir, ladder, probe, signal);

    const outputPrefix = `videos/${options.uploadId}/hls/a${options.attempt}/`;
    const outputBytes = await uploadDirectory(options.store, outDir, outputPrefix, signal);
    signal.throwIfAborted();
    return {
      probe,
      renditions,
      outputPrefix,
      manifestKey: `${outputPrefix}master.m3u8`,
      thumbnailKey: hasThumbnail ? `${outputPrefix}thumb.jpg` : null,
      outputBytes,
    };
  } catch (error) {
    if (deadline.signal.aborted) throw deadline.signal.reason;
    if (signal.aborted) throw new VideoJobError('ABORTED', 'أُوقفت المهمة', false);
    throw error;
  } finally {
    clearTimeout(timer);
    await rm(work, { recursive: true, force: true });
  }
}

/** Bound even a storage adapter that fails to settle its promise on abort. */
function abortable<T>(operation: Promise<T>, signal: AbortSignal, disposeLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const aborted = () => reject(signal.reason);
    if (signal.aborted) aborted();
    else signal.addEventListener('abort', aborted, { once: true });
    operation.then((value) => {
      signal.removeEventListener('abort', aborted);
      if (signal.aborted) disposeLate?.(value);
      else resolve(value);
    }, (error: unknown) => {
      signal.removeEventListener('abort', aborted);
      reject(error);
    });
  });
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).size > 0;
  } catch {
    return false;
  }
}

/**
 * فحص المخرجات قبل رفعها — لا يُعلن مقطعٌ جاهزاً لأن FFmpeg خرج بصفر.
 *
 * لكل جودة: قائمتها مكتملة (`ENDLIST`)، كل ملف تشير إليه موجودٌ وغير فارغ،
 * مجموع مددها يطابق المصدر، وffprobe يقرأ منها الأبعاد المتوقّعة والصوت إن
 * كان في المصدر صوت.
 */
async function verifyOutputs(
  bins: FfmpegBinaries,
  outDir: string,
  ladder: ReturnType<typeof computeLadder>,
  probe: ProbeResult,
  signal: AbortSignal,
): Promise<ProducedRendition[]> {
  const fail = (message: string) => new VideoJobError('VERIFY_FAILED', message, false);
  const master = await readFile(join(outDir, 'master.m3u8'), 'utf8').catch(() => '');
  if (!master.startsWith('#EXTM3U')) throw fail('لم تُنتج القائمة الرئيسية');

  const bandwidths = new Map<string, number>();
  const lines = master.split(/\r?\n/);
  lines.forEach((line, index) => {
    const bw = /BANDWIDTH=(\d+)/.exec(line);
    const next = lines[index + 1]?.trim();
    if (bw && next) bandwidths.set(next.split('/')[0]!, Number(bw[1]));
  });

  const produced: ProducedRendition[] = [];
  for (const rendition of ladder) {
    signal.throwIfAborted();
    const dir = join(outDir, rendition.name);
    const playlist = await readFile(join(dir, 'index.m3u8'), 'utf8').catch(() => '');
    if (!playlist.includes('#EXT-X-ENDLIST')) throw fail(`قائمة ${rendition.name} غير مكتملة`);
    const files = variantFiles(playlist);
    if (files.length < 2) throw fail(`لا أجزاء في ${rendition.name}`);
    for (const file of files) {
      if (!(await exists(join(dir, file)))) throw fail(`الجزء ${file} مفقود في ${rendition.name}`);
    }
    const total = [...playlist.matchAll(/#EXTINF:([0-9.]+)/g)].reduce(
      (sum, m) => sum + Number(m[1]),
      0,
    );
    const tolerance = Math.max(1.5, probe.durationSeconds * 0.02);
    if (Math.abs(total - probe.durationSeconds) > tolerance) {
      throw fail(`مدة ${rendition.name} (${total.toFixed(1)}ث) لا تطابق المصدر`);
    }
    const check = await runProcess(
      bins.ffprobe,
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_type,width,height',
        '-of',
        'json',
        join(dir, 'index.m3u8'),
      ],
      { timeoutMs: 120_000, signal },
    );
    assertSucceeded(check, `فحص ${rendition.name}`);
    const streams = (JSON.parse(check.stdout) as { streams?: Record<string, unknown>[] }).streams ?? [];
    const video = streams.find((s) => s.codec_type === 'video');
    if (Number(video?.width) !== rendition.width || Number(video?.height) !== rendition.height) {
      throw fail(`أبعاد ${rendition.name} غير المتوقّعة`);
    }
    if (probe.hasAudio && !streams.some((s) => s.codec_type === 'audio')) {
      throw fail(`الصوت مفقود في ${rendition.name}`);
    }
    produced.push({
      name: rendition.name,
      width: rendition.width,
      height: rendition.height,
      bandwidth: bandwidths.get(rendition.name) ?? rendition.maxrateKbps * 1000,
    });
  }
  return produced;
}

async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

export async function uploadDirectory(
  store: VideoObjectStore,
  dir: string,
  prefix: string,
  signal: AbortSignal,
): Promise<number> {
  const files = await listFiles(dir);
  const stopped = new AbortController();
  const uploadSignal = AbortSignal.any([signal, stopped.signal]);
  let total = 0;
  let cursor = 0;
  // ستة رفعات متوازية: تكفي لإشباع الشبكة دون إغراق الحاوية بطلبات.
  const worker = async () => {
    while (cursor < files.length) {
      uploadSignal.throwIfAborted();
      const file = files[cursor++]!;
      const key = prefix + relative(dir, file).split(sep).join(posix.sep);
      const extension = file.slice(file.lastIndexOf('.'));
      const body = await readFile(file);
      total += body.length;
      try {
        await store.put(key, body, {
          contentType: CONTENT_TYPES[extension] ?? 'application/octet-stream',
          cacheControl: extension === '.m3u8' ? 'private, no-cache' : IMMUTABLE,
        }, uploadSignal);
      } catch (error) {
        stopped.abort();
        throw new VideoJobError('STORAGE', `تعذّر رفع ${key}: ${(error as Error).message}`, false);
      }
    }
  };
  // Wait for every aborted in-flight PUT to settle before the caller purges
  // this attempt's prefix. Otherwise a sibling could recreate objects after
  // cleanup, leaking storage on every failed processing attempt.
  const results = await Promise.allSettled(Array.from({ length: Math.min(6, files.length) }, worker));
  const failure = results.find((result) => result.status === 'rejected');
  if (failure?.status === 'rejected') throw failure.reason;
  return total;
}
