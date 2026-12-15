import { describe, expect, it } from 'vitest';
import { checkMasterPlaylist, signVariantPlaylist, variantFiles } from './playback/hls-playlist';
import { signPlaybackToken, verifyPlaybackToken } from './playback/playback-token';
import {
  buildTranscodeArgs,
  computeLadder,
  parseProbe,
  processingBudgetMs,
  TIMEOUT_OVERHEAD_MS,
  type ProbeResult,
} from './processing/ladder';
import { sanitizeError } from './processing/job-queue';
import { sniffContainer, videoExtension } from './upload/media-sniff';
import { MIN_PART_BYTES, partLength, partsProblem, planParts } from './upload/upload-plan';
import { playbackSecret, uploadProvider, videoS3Config } from './video-config';
import { videoEvent } from './video-events';

const MB = 1024 * 1024;

describe('planParts — تقسيم الرفع المتعدّد', () => {
  it('ملف صغير = جزء واحد بحجمه', () => {
    const plan = planParts(3 * MB);
    expect(plan).toEqual({ partSize: MIN_PART_BYTES, partCount: 1 });
    expect(partLength(3 * MB, plan, 1)).toBe(3 * MB);
  });

  it('٢ غيغا = ٢٥٦ جزءاً من ٨ م.ب، والأخير بحجمه الدقيق', () => {
    const size = 2048 * MB + 123;
    const plan = planParts(size);
    expect(plan.partSize).toBe(8 * MB);
    expect(plan.partCount).toBe(257);
    expect(partLength(size, plan, 257)).toBe(123);
  });

  it('لا يتجاوز حدّ S3 (١٠٠٠٠ جزء) حتى لملف ضخم', () => {
    const plan = planParts(200 * 1024 * MB);
    expect(plan.partCount).toBeLessThanOrEqual(10_000);
    expect(plan.partSize % MB).toBe(0);
  });

  it('يرفض رقم جزء خارج الملف وحجماً غير صالح', () => {
    const plan = planParts(10 * MB);
    expect(() => partLength(10 * MB, plan, 0)).toThrow(RangeError);
    expect(() => partLength(10 * MB, plan, 3)).toThrow(RangeError);
    expect(() => planParts(0)).toThrow(RangeError);
    expect(() => planParts(1.5)).toThrow(RangeError);
  });

  it('يكشف جزءاً ناقصاً أو بحجم مخالف قبل الإكمال', () => {
    const size = 20 * MB;
    const plan = planParts(size);
    const full = [
      { partNumber: 1, size: 8 * MB },
      { partNumber: 2, size: 8 * MB },
      { partNumber: 3, size: 4 * MB },
    ];
    expect(partsProblem(size, plan, full)).toBeNull();
    expect(partsProblem(size, plan, full.slice(0, 2))).toMatch(/لم تصل 1 من 3/);
    expect(partsProblem(size, plan, [...full.slice(0, 2), { partNumber: 3, size: 5 * MB }])).toMatch(
      /الجزء 3/,
    );
  });
});

describe('sniffContainer — الصيغة من البايتات لا من الاسم', () => {
  const box = (type: string, size = 24) => {
    const b = Buffer.alloc(size);
    b.writeUInt32BE(size, 0);
    b.write(type, 4, 'latin1');
    return b;
  };

  it('MP4/MOV يبدأ بصندوق ftyp', () => {
    expect(sniffContainer(Buffer.concat([box('ftyp'), Buffer.alloc(16)]))).toBe('isobmff');
  });
  it('QuickTime قديم يسبق ftyp فيه صندوق wide', () => {
    expect(sniffContainer(Buffer.concat([box('wide', 8), box('mdat')]))).toBe('isobmff');
  });
  it('WebM/MKV بتوقيع EBML', () => {
    expect(sniffContainer(Buffer.from('1a45dfa3a3428680', 'hex'))).toBe('matroska');
  });
  it('HTML أو PNG بامتداد mp4 ← ليس مقطعاً', () => {
    expect(sniffContainer(Buffer.from('<!doctype html><html>'))).toBeNull();
    expect(sniffContainer(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))).toBeNull();
    expect(sniffContainer(Buffer.alloc(4))).toBeNull();
  });
  it('الامتداد قائمة سماح — والاسم العربي لا يضرّ', () => {
    expect(videoExtension('شرح الدرس الأول.MP4')).toBe('mp4');
    expect(videoExtension('lecture.mov')).toBe('mov');
    expect(videoExtension('slides.pdf')).toBeNull();
    expect(videoExtension('evil.mp4.exe')).toBeNull();
  });
});

describe('رمز جلسة المشاهدة', () => {
  const secret = Buffer.alloc(32, 9);
  const claims = { u: 'up-1', s: 'student-1', e: 2_000_000_000, k: 'watch' as const };

  it('يتحقّق من رمزٍ سليم ويعيد حمولته', () => {
    const token = signPlaybackToken(claims, secret);
    expect(verifyPlaybackToken(token, secret, 1_900_000_000)).toEqual({ claims });
  });

  it('يرفض رمزاً عُدّلت حمولته (تغيير المقطع أو الغرض)', () => {
    const token = signPlaybackToken(claims, secret);
    const [, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, u: 'up-2' })).toString('base64url');
    expect(verifyPlaybackToken(`${forged}.${sig}`, secret)).toEqual({ problem: 'signature' });
    const review = Buffer.from(JSON.stringify({ ...claims, k: 'review' })).toString('base64url');
    expect(verifyPlaybackToken(`${review}.${sig}`, secret)).toEqual({ problem: 'signature' });
  });

  it('يرفض رمزاً بمفتاح آخر، ورمزاً منتهياً، وحطاماً', () => {
    const token = signPlaybackToken(claims, secret);
    expect(verifyPlaybackToken(token, Buffer.alloc(32, 1))).toEqual({ problem: 'signature' });
    expect(verifyPlaybackToken(token, secret, 2_000_000_001)).toEqual({ problem: 'expired' });
    expect(verifyPlaybackToken('abc', secret)).toEqual({ problem: 'malformed' });
    expect(verifyPlaybackToken('a.b.c', secret)).toEqual({ problem: 'malformed' });
    expect(verifyPlaybackToken('x'.repeat(700), secret)).toEqual({ problem: 'malformed' });
  });

  it('مفتاح التوقيع مشتقّ من JWT ولا يساويه، أو صريح حين يُضبط', () => {
    const derived = playbackSecret({ JWT_ACCESS_SECRET: 'jwt-secret-value-1234' });
    expect(derived.length).toBe(32);
    expect(derived.toString('utf8')).not.toContain('jwt-secret');
    expect(playbackSecret({ VIDEO_PLAYBACK_SECRET: 'x'.repeat(40) }).toString()).toBe('x'.repeat(40));
    expect(() => playbackSecret({})).toThrow();
  });
});

describe('قوائم HLS — كل جزء موقّع، ولا شيء خارج المجلّد', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-STREAM-INF:BANDWIDTH=3174379,RESOLUTION=1280x720',
    '720p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=893452,RESOLUTION=640x360',
    '360p/index.m3u8',
  ].join('\n');
  const variant = [
    '#EXTM3U',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-MAP:URI="init_0.mp4"',
    '#EXTINF:6.000000,',
    'seg_00000.m4s',
    '#EXTINF:2.000000,',
    'seg_00001.m4s',
    '#EXT-X-ENDLIST',
  ].join('\n');

  it('القائمة الرئيسية تمرّ حين تشير لجودات معروفة فقط', () => {
    expect(checkMasterPlaylist(master, new Set(['720p', '360p']))).toBe(master);
    expect(() => checkMasterPlaylist(master, new Set(['720p']))).toThrow();
    expect(() =>
      checkMasterPlaylist('#EXTM3U\nhttps://evil.example/x.m3u8', new Set(['720p'])),
    ).toThrow();
  });

  it('يستبدل كل جزء وملف التهيئة برابط موقّع', async () => {
    const signed = await signVariantPlaylist(variant, async (file) => `https://s3.test/${file}?sig=1`);
    expect(signed).toContain('#EXT-X-MAP:URI="https://s3.test/init_0.mp4?sig=1"');
    expect(signed).toContain('https://s3.test/seg_00000.m4s?sig=1');
    expect(signed).toContain('https://s3.test/seg_00001.m4s?sig=1');
    expect(signed).not.toMatch(/^seg_/m);
    expect(variantFiles(variant)).toEqual(['init_0.mp4', 'seg_00000.m4s', 'seg_00001.m4s']);
  });

  it('يرفض قائمةً عُبث بها لتوقيع مفتاح خارج المقطع', async () => {
    const evil = variant.replace('seg_00001.m4s', '../../other-video/original');
    await expect(signVariantPlaylist(evil, async (f) => f)).rejects.toThrow();
    await expect(
      signVariantPlaylist(variant.replace('#EXT-X-ENDLIST', ''), async (f) => f),
    ).rejects.toThrow(/غير مكتملة/);
  });
});

describe('سلّم الجودات', () => {
  const probe = (overrides: Partial<ProbeResult>): ProbeResult => ({
    durationSeconds: 60,
    width: 1920,
    height: 1080,
    fps: 30,
    videoCodec: 'h264',
    hasAudio: true,
    audioCodec: 'aac',
    videoBitrate: 8_000_000,
    formatName: 'mov,mp4',
    rotation: 0,
    ...overrides,
  });

  it('لا يكبّر: مصدر 720p لا ينتج 1080p', () => {
    expect(computeLadder(probe({ width: 1280, height: 720 })).map((r) => r.name)).toEqual([
      '720p',
      '480p',
      '360p',
    ]);
  });

  it('مصدر 4K يقف عند 1080p', () => {
    expect(computeLadder(probe({ width: 3840, height: 2160 }))[0]).toMatchObject({
      name: '1080p',
      width: 1920,
      height: 1080,
    });
  });

  it('العمودي يُقاس على ضلعه الأقصر وبأبعاد زوجية', () => {
    const ladder = computeLadder(probe({ width: 1080, height: 1920 }));
    expect(ladder[0]).toMatchObject({ name: '1080p', width: 1080, height: 1920 });
    for (const r of ladder) {
      expect(r.width % 2).toBe(0);
      expect(r.height % 2).toBe(0);
    }
  });

  it('٦٠ إطاراً تُرمَّز ٣٠ بمعدّل ٣٠، ومعدّل المصدر سقفٌ لا يُتجاوز', () => {
    const fast = computeLadder(probe({ fps: 60 }));
    expect(fast[0]!.videoKbps).toBe(5000);
    const low = computeLadder(probe({ videoBitrate: 1_000_000 }));
    expect(low[0]!.videoKbps).toBeLessThanOrEqual(1050);
  });

  it('ما فوق ٣٠ إطاراً يمرّ بمرشّح fps=30 (٦٠ و٣٠٫٣)، و٢٩٫٩٧ لا يُمسّ', () => {
    const p60 = probe({ fps: 60 });
    const args = buildTranscodeArgs({
      input: 'in', outputDir: 'out', ladder: computeLadder(p60), probe: p60, preset: 'veryfast', threads: 0,
    });
    expect(args[args.indexOf('-filter_complex') + 1]).toContain('[s0]fps=30,scale=1920:1080');
    expect(args[args.indexOf('-g') + 1]).toBe('60');
    const ntsc = probe({ fps: 29.97 });
    const plain = buildTranscodeArgs({
      input: 'in', outputDir: 'out', ladder: computeLadder(ntsc), probe: ntsc, preset: 'veryfast', threads: 0,
    });
    expect(plain[plain.indexOf('-filter_complex') + 1]).not.toContain('fps=');
    const vfr = probe({ fps: 30.3 });
    const capped = buildTranscodeArgs({
      input: 'in', outputDir: 'out', ladder: computeLadder(vfr), probe: vfr, preset: 'veryfast', threads: 0,
    });
    expect(capped[capped.indexOf('-filter_complex') + 1]).toContain('fps=30,');
  });

  it('مهلة المعالجة على قدر المقطع ولا تقلّ عن المضبوطة', () => {
    const floor = 120 * 60_000;
    // مقطع قصير: المهلة المضبوطة كما هي.
    expect(processingBudgetMs(600, floor)).toBe(floor);
    // محاضرة ٢:٥٦ (المقطع الذي فشل بالمهلة الثابتة): ضعف مدتها + الهامش.
    expect(processingBudgetMs(10_566.4, floor)).toBe(Math.ceil(10_566.4 * 2000) + TIMEOUT_OVERHEAD_MS);
    expect(processingBudgetMs(10_566.4, floor)).toBeGreaterThan(6 * 60 * 60_000);
    expect(processingBudgetMs(3600, floor, 3)).toBe(3 * 3_600_000 + TIMEOUT_OVERHEAD_MS);
    // معامل غير صالح يعود للافتراضي.
    expect(processingBudgetMs(3600, 0, Number.NaN)).toBe(processingBudgetMs(3600, 0));
  });

  it('أمر FFmpeg: إطارات مفتاحية متزامنة وصوت لكل جودة عند وجوده', () => {
    const p = probe({});
    const args = buildTranscodeArgs({
      input: 'in',
      outputDir: 'out',
      ladder: computeLadder(p),
      probe: p,
      preset: 'veryfast',
      threads: 0,
    });
    expect(args).toContain('-sc_threshold');
    expect(args[args.indexOf('-force_key_frames') + 1]).toBe('expr:gte(t,n_forced*2)');
    expect(args[args.indexOf('-var_stream_map') + 1]).toBe(
      'v:0,a:0,name:1080p v:1,a:1,name:720p v:2,a:2,name:480p v:3,a:3,name:360p',
    );
    const silent = buildTranscodeArgs({
      input: 'in',
      outputDir: 'out',
      ladder: computeLadder({ ...p, hasAudio: false }),
      probe: { ...p, hasAudio: false },
      preset: 'veryfast',
      threads: 2,
    });
    expect(silent).not.toContain('0:a:0');
    expect(silent).toContain('-threads');
  });

  it('parseProbe: يطبّق التدوير ويتجاهل صورة الغلاف ويرفض ما لا فيديو فيه', () => {
    const parsed = parseProbe({
      format: { duration: '12.5', format_name: 'mov,mp4' },
      streams: [
        { codec_type: 'video', disposition: { attached_pic: 1 }, width: 600, height: 600 },
        {
          codec_type: 'video',
          width: 1920,
          height: 1080,
          avg_frame_rate: '30000/1001',
          codec_name: 'h264',
          side_data_list: [{ rotation: -90 }],
        },
      ],
    });
    expect(parsed).toMatchObject({ width: 1080, height: 1920, hasAudio: false, rotation: 270 });
    expect(parsed.fps).toBeCloseTo(29.97, 1);
    expect(() => parseProbe({ streams: [{ codec_type: 'audio' }], format: { duration: '3' } })).toThrow(
      /مسار فيديو/,
    );
    expect(() =>
      parseProbe({ streams: [{ codec_type: 'video', width: 100, height: 80 }], format: { duration: '3' } }),
    ).toThrow(/144/);
  });
});

describe('الإعدادات والسجلات', () => {
  it('المزوّد الافتراضي Bunny؛ CranL لا يُفعَّل إلا صراحةً', () => {
    expect(uploadProvider({})).toBe('BUNNY');
    expect(uploadProvider({ VIDEO_STORAGE_PROVIDER: 'cranl_s3' })).toBe('CRANL');
  });

  it('إعداد S3 ناقص = غير مهيّأ، لا إقلاع ساقط', () => {
    expect(videoS3Config({ VIDEO_S3_ENDPOINT: 'https://x.r2.cloudflarestorage.com' })).toBeNull();
    expect(
      videoS3Config({
        VIDEO_S3_ENDPOINT: 'https://x.r2.cloudflarestorage.com/',
        VIDEO_S3_BUCKET: 'b',
        VIDEO_S3_ACCESS_KEY_ID: 'k',
        VIDEO_S3_SECRET_ACCESS_KEY: 's',
      }),
    ).toMatchObject({ endpoint: 'https://x.r2.cloudflarestorage.com', region: 'auto', forcePathStyle: true });
  });

  it('لا يُسجَّل رابط موقّع ولا رمز في سطر الحدث', () => {
    const lines: string[] = [];
    const logger = { log: (l: string) => lines.push(l), warn: (l: string) => lines.push(l) };
    videoEvent(logger, 'playback.denied', {
      url: 'https://s3.test/x?X-Amz-Signature=abc',
      reason: 'expired',
    });
    expect(lines[0]).toContain('"reason":"expired"');
    expect(lines[0]).not.toContain('X-Amz');
    expect(sanitizeError('fetch https://s3.test/a?X-Amz-Signature=1 failed')).toBe('fetch [url] failed');
  });
});
