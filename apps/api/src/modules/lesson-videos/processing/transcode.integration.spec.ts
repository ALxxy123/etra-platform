import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FsVideoStore } from '../storage/fs-video-store';
import { ffmpegBinaries } from './ffmpeg';
import { VideoJobError } from './ladder';
import { transcodeUpload, type TranscodeResult } from './transcode';

/**
 * ترميز حقيقي بـFFmpeg على مقاطع يولّدها FFmpeg نفسه — لا محاكاة.
 *
 * يُتخطّى حين لا يوجد FFmpeg على الجهاز (CI بلا الحزمة). الحاوية هنا على
 * القرص (`FsVideoStore`): الاختبار يُثبت الترميز والفحص، لا سلوك CranL.
 */
const bins = ffmpegBinaries(process.env);
const hasFfmpeg =
  spawnSync(bins.ffmpeg, ['-version'], { windowsHide: true }).status === 0 &&
  spawnSync(bins.ffprobe, ['-version'], { windowsHide: true }).status === 0;
if (process.env.REQUIRE_VIDEO_FFMPEG === '1' && !hasFfmpeg) {
  throw new Error('REQUIRE_VIDEO_FFMPEG=1 requires working FFmpeg and FFprobe binaries.');
}

// مسار بالعربية ومسافات: الأوامر تُمرَّر بلا قشرة فلا يُفسَّر شيء منه.
const root = mkdtempSync(join(tmpdir(), 'etra مقاطع '));
const sources = join(root, 'مصادر');
const store = new FsVideoStore(join(root, 'bucket'));

function ffmpeg(args: string[]) {
  const result = spawnSync(bins.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    windowsHide: true,
  });
  if (result.status !== 0) throw new Error(result.stderr.toString());
}

function ffprobeJson(file: string) {
  const result = spawnSync(
    bins.ffprobe,
    ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', file],
    { windowsHide: true },
  );
  return JSON.parse(result.stdout.toString()) as {
    streams: { codec_type: string; width?: number; height?: number }[];
    format: { duration: string };
  };
}

/** مصدر عالي المعدّل: الضجيج يمنع الضغط فيبقى معدّل البت فوق كل الجودات. */
function source(name: string, size: string, seconds: number, audio: boolean) {
  const file = join(sources, name);
  ffmpeg([
    '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30,noise=alls=30:allf=t`,
    ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'] : []),
    '-t', String(seconds),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '9M', '-pix_fmt', 'yuv420p',
    ...(audio ? ['-c:a', 'aac', '-shortest'] : []),
    file,
  ]);
  return file;
}

async function run(uploadId: string, file: string): Promise<TranscodeResult> {
  await store.put(`videos/${uploadId}/original`, readFileSync(file), {
    contentType: 'application/octet-stream',
  });
  return transcodeUpload({
    store,
    bins,
    uploadId,
    originalKey: `videos/${uploadId}/original`,
    attempt: 1,
    tmpRoot: root,
    preset: 'ultrafast',
    threads: 0,
    timeoutMs: 180_000,
  });
}

function bucketFile(key: string) {
  return join(root, 'bucket', ...key.split('/'));
}

describe.skipIf(!hasFfmpeg)('transcodeUpload — FFmpeg حقيقي', () => {
  beforeAll(() => mkdirSync(sources, { recursive: true }));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('1080p أفقي بصوت ← أربع جودات بأبعاد صحيحة وأجزاء متزامنة', async () => {
    const result = await run('landscape-1080', source('أفقي.mp4', '1920x1080', 7, true));

    expect(result.renditions.map((r) => [r.name, r.width, r.height])).toEqual([
      ['1080p', 1920, 1080],
      ['720p', 1280, 720],
      ['480p', 854, 480],
      ['360p', 640, 360],
    ]);
    expect(result.thumbnailKey).toBe('videos/landscape-1080/hls/a1/thumb.jpg');
    const master = readFileSync(bucketFile(result.manifestKey), 'utf8');
    expect(master).toContain('RESOLUTION=1920x1080');
    expect(master).toContain('720p/index.m3u8');

    // كل الجودات تقطع عند اللحظات نفسها — شرط التبديل السلس.
    const durations = result.renditions.map((r) =>
      [...readFileSync(bucketFile(`${result.outputPrefix}${r.name}/index.m3u8`), 'utf8').matchAll(/#EXTINF:([0-9.]+)/g)]
        .map((m) => m[1]),
    );
    for (const list of durations) expect(list).toEqual(durations[0]);

    const probe = ffprobeJson(bucketFile(`${result.outputPrefix}720p/index.m3u8`));
    expect(probe.streams.some((s) => s.codec_type === 'audio')).toBe(true);
    expect(Number(probe.format.duration)).toBeGreaterThan(6.5);
    expect(result.probe.hasAudio).toBe(true);
    expect(store.contentTypes.get(`${result.outputPrefix}720p/index.m3u8`)).toBe(
      'application/vnd.apple.mpegurl',
    );
  });

  it('عمودي 1080×1920 ← يُقاس على الضلع الأقصر ولا يُمطّ', async () => {
    const result = await run('portrait', source('عمودي.mp4', '1080x1920', 5, true));
    expect(result.renditions.map((r) => [r.name, r.width, r.height])).toEqual([
      ['1080p', 1080, 1920],
      ['720p', 720, 1280],
      ['480p', 480, 854],
      ['360p', 360, 640],
    ]);
  });

  it('دقة منخفضة 480×270 ← جودة واحدة بدقّة المصدر، بلا تكبير', async () => {
    const result = await run('low', source('منخفض.mp4', '480x270', 4, true));
    expect(result.renditions.map((r) => [r.name, r.width, r.height])).toEqual([['270p', 480, 270]]);
  });

  it('بلا صوت ← الجودات بلا مسار صوت ولا يفشل الفحص', async () => {
    const result = await run('silent', source('صامت.mp4', '1280x720', 4, false));
    expect(result.renditions.map((r) => r.name)).toEqual(['720p', '480p', '360p']);
    const probe = ffprobeJson(bucketFile(`${result.outputPrefix}480p/index.m3u8`));
    expect(probe.streams.some((s) => s.codec_type === 'audio')).toBe(false);
    expect(result.probe.hasAudio).toBe(false);
  });

  it('مقطع بوسم تدوير ٩٠° ← يُعامَل عمودياً كما يُعرض', async () => {
    const flat = source('مدوّر-أصل.mp4', '1280x720', 4, true);
    const rotated = join(sources, 'مدوّر.mp4');
    ffmpeg(['-display_rotation:v:0', '90', '-i', flat, '-c', 'copy', rotated]);
    const result = await run('rotated', rotated);
    expect(result.probe.width).toBe(720);
    expect(result.probe.height).toBe(1280);
    expect(result.renditions[0]).toMatchObject({ name: '720p', width: 720, height: 1280 });
  });

  it('معدّل مصدرٍ منخفض ← لا حشو فوق معدّله، وتُحذف جودات لا توفّر شيئاً', async () => {
    const file = join(sources, 'شاشة.mp4');
    // تسجيل شاشة نموذجي: 1080p بمعدّل ٦٠٠ ك.ب/ث.
    ffmpeg([
      '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-t', '4',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '600k', '-pix_fmt', 'yuv420p', file,
    ]);
    const result = await run('screencast', file);
    expect(result.renditions.length).toBeLessThan(4);
    expect(result.renditions[0]!.name).toBe('1080p');
  });

  it('ملف تالف ← INVALID_MEDIA دائم، فلا تُهدر عليه محاولات', async () => {
    const file = join(sources, 'تالف.mp4');
    writeFileSync(file, Buffer.concat([Buffer.from('0000001866747970', 'hex'), Buffer.alloc(4096, 7)]));
    const error = await run('corrupt', file).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(VideoJobError);
    expect(error).toMatchObject({ code: 'INVALID_MEDIA', permanent: true });
  });

  it('صيغة غير مقطع (صورة PNG) ← INVALID_MEDIA', async () => {
    const file = join(sources, 'صورة.png');
    ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:size=320x240', '-frames:v', '1', file]);
    const error = await run('image', file).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'INVALID_MEDIA', permanent: true });
  });

  it('لا يترك ملفات مؤقتة بعد النجاح أو الفشل', async () => {
    const leftovers = spawnSync('node', [
      '-e',
      `console.log(require('fs').readdirSync(${JSON.stringify(root)}).filter(n => n.startsWith('etra-video-')).length)`,
    ]);
    expect(leftovers.stdout.toString().trim()).toBe('0');
  });
});
