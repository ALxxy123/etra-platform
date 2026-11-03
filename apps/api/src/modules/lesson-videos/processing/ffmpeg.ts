import { spawn } from 'node:child_process';
import { parseProbe, VideoJobError, type ProbeResult } from './ladder';

export interface FfmpegBinaries {
  ffmpeg: string;
  ffprobe: string;
}

export function ffmpegBinaries(env: Record<string, string | undefined>): FfmpegBinaries {
  return {
    ffmpeg: env.VIDEO_FFMPEG_PATH?.trim() || 'ffmpeg',
    ffprobe: env.VIDEO_FFPROBE_PATH?.trim() || 'ffprobe',
  };
}

export interface RunOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  onStdoutLine?: (line: string) => void;
}

export interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderrTail: string;
  timedOut: boolean;
  aborted: boolean;
}

const STDERR_TAIL = 4000;
/** مخرج ffprobe بصيغة JSON لا يتجاوز هذا في الواقع؛ ما زاد يُقطع. */
const STDOUT_LIMIT = 2 * 1024 * 1024;

/**
 * يشغّل برنامجاً خارجياً بلا قشرة (`shell: false`): مسار ملفٍ عربي أو
 * بمسافات يُمرَّر كما هو ولا يُفسَّر أوامرَ. وكل تشغيل له مهلة تقتله.
 */
export function runProcess(bin: string, args: string[], options: RunOptions): Promise<RunResult> {
  if (options.signal?.aborted) {
    return Promise.resolve({ code: null, signal: null, stdout: '', stderrTail: '', timedOut: false, aborted: true });
  }
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { shell: false, windowsHide: true });
    let stdout = '';
    let pending = '';
    let stderrTail = '';
    let timedOut = false;
    let aborted = false;

    const kill = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeoutMs);
    const onAbort = () => {
      aborted = true;
      kill();
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (stdout.length < STDOUT_LIMIT) stdout += chunk;
      if (!options.onStdoutLine) return;
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? '';
      for (const line of lines) options.onStdoutLine(line);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-STDERR_TAIL);
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (error.code === 'ENOENT') {
        reject(
          new VideoJobError(
            'FFMPEG_MISSING',
            `البرنامج ${bin} غير مثبّت على العامل`,
            false,
          ),
        );
      } else reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      resolve({ code, signal, stdout, stderrTail, timedOut, aborted });
    });
  });
}

/** يرمي `VideoJobError` مصنّفاً حين لا ينجح التشغيل. */
export function assertSucceeded(result: RunResult, what: string): void {
  if (result.aborted) throw new VideoJobError('ABORTED', `${what}: أوقف العامل المهمة`, false);
  if (result.timedOut) throw new VideoJobError('TIMEOUT', `${what}: تجاوز المهلة`, false);
  if (result.signal) {
    // SIGKILL من النظام = نفاد الذاكرة غالباً؛ ليس عيباً في الملف.
    throw new VideoJobError('WORKER_RESOURCES', `${what}: أُنهي بالإشارة ${result.signal}`, false);
  }
  if (result.code !== 0) {
    throw new VideoJobError(
      'TRANSCODE_FAILED',
      `${what} فشل (${result.code}): ${result.stderrTail.trim().split('\n').slice(-3).join(' | ')}`,
      false,
    );
  }
}

export async function probeFile(
  bins: FfmpegBinaries,
  file: string,
  timeoutMs = 120_000,
  signal?: AbortSignal,
): Promise<ProbeResult> {
  const result = await runProcess(
    bins.ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file],
    { timeoutMs, signal },
  );
  if (result.aborted || result.timedOut || result.signal) assertSucceeded(result, 'ffprobe');
  if (result.code !== 0) {
    // ffprobe لا يفهم الملف أصلاً: معيبٌ أو ليس مقطعاً — إعادة المحاولة عبث.
    throw new VideoJobError('INVALID_MEDIA', 'الملف تالف أو ليس مقطع فيديو مدعوماً.', true);
  }
  let json: unknown;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    throw new VideoJobError('INVALID_MEDIA', 'تعذّرت قراءة بيانات المقطع.', true);
  }
  return parseProbe(json);
}

export async function ffmpegVersion(bins: FfmpegBinaries): Promise<string | null> {
  try {
    const result = await runProcess(bins.ffmpeg, ['-hide_banner', '-version'], {
      timeoutMs: 15_000,
    });
    return result.code === 0 ? (result.stdout.split('\n')[0]?.trim() ?? null) : null;
  } catch {
    return null;
  }
}
