/**
 * سلّم الجودات وأوامر FFmpeg — دوال صرفة تُختبر بلا FFmpeg.
 *
 * القاعدة: لا جودة أعلى من المصدر. مقطع 720p لا يصير «1080p» بالتكبير؛
 * التكبير يضاعف الحجم والحزمة ولا يضيف تفصيلة واحدة. والجودة تُقاس على
 * **الضلع الأقصر** لا على الارتفاع: مقطع جوال عمودي 1080×1920 هو 1080p.
 */

export interface ProbeResult {
  durationSeconds: number;
  /** الأبعاد كما تُعرض (بعد تطبيق التدوير) */
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  hasAudio: boolean;
  audioCodec: string | null;
  /** بت/ثانية للفيديو وحده إن عُرف */
  videoBitrate: number | null;
  formatName: string;
  rotation: number;
}

export interface Rendition {
  name: string;
  width: number;
  height: number;
  /** ك.ب/ث للفيديو */
  videoKbps: number;
  maxrateKbps: number;
  bufsizeKbps: number;
}

export const TARGETS = [1080, 720, 480, 360] as const;
const BASE_KBPS: Record<number, number> = { 1080: 5000, 720: 2800, 480: 1400, 360: 800 };
export const AUDIO_KBPS = 128;
/** HLS: جزء كل ٦ ثوانٍ، وإطار مفتاحي كل ثانيتين في كل الجودات معاً. */
export const SEGMENT_SECONDS = 6;
export const KEYFRAME_SECONDS = 2;
export const MAX_DURATION_SECONDS = 6 * 60 * 60;
export const MIN_SHORT_SIDE = 144;
const MAX_SIDE = 8192;
/**
 * أعلى معدّل إطارات في مخرجات HLS. الدروس تسجيل شاشة وشرح: ٦٠ إطاراً لا تضيف
 * للطالب شيئاً، وتضاعف زمن الترميز. لا يمسّ وضع `VIDEO_PROCESSING_MODE=direct`
 * الذي يشغّل الأصل بلا عامل.
 */
export const MAX_OUTPUT_FPS = 30;

/** دقائق معالجة مسموحة لكل دقيقة مقطع. المقيس على CranL ≈ ١٫٣ لـ1080p60 تحت الحمل. */
export const DEFAULT_TIMEOUT_FACTOR = 2;
/** هامش التنزيل والفحص والتحقّق ورفع المخرجات، فوق زمن الترميز. */
export const TIMEOUT_OVERHEAD_MS = 30 * 60_000;

/**
 * مهلة المهمة بعد معرفة مدة المقطع: مدته × المعامل + الهامش، ولا تقلّ عن
 * المهلة المضبوطة. مقطع ٣ ساعات بالمعامل ٢ ⇒ ٦٫٥ ساعة، ومقطع ١٠ دقائق ⇒ المهلة
 * المضبوطة كما هي. أطول مقطع مقبول (٦ ساعات) ⇒ ١٢٫٥ ساعة؛ الإجارة تُجدَّد طوال المهمة.
 */
export function processingBudgetMs(durationSeconds: number, floorMs: number, factor = DEFAULT_TIMEOUT_FACTOR): number {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : DEFAULT_TIMEOUT_FACTOR;
  const scaled = Math.ceil(durationSeconds * 1000 * safeFactor) + TIMEOUT_OVERHEAD_MS;
  return Math.max(floorMs, scaled);
}

export class VideoJobError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** دائمٌ: إعادة المحاولة لن تغيّر النتيجة (الملف نفسه معيب). */
    readonly permanent: boolean,
  ) {
    super(message);
    this.name = 'VideoJobError';
  }
}

const invalid = (message: string) => new VideoJobError('INVALID_MEDIA', message, true);

function parseRate(rate: unknown): number {
  if (typeof rate !== 'string') return 0;
  const [num, den] = rate.split('/').map(Number);
  if (!num || !Number.isFinite(num)) return 0;
  const value = den ? num / den : num;
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function rotationOf(stream: Record<string, unknown>): number {
  const sideData = stream.side_data_list as { rotation?: number }[] | undefined;
  const fromSide = sideData?.find((entry) => typeof entry.rotation === 'number')?.rotation;
  const tags = stream.tags as Record<string, string> | undefined;
  const raw = fromSide ?? (tags?.rotate ? Number(tags.rotate) : 0);
  const normalized = ((Math.round(raw) % 360) + 360) % 360;
  return normalized;
}

/** يفسّر مخرج `ffprobe -print_format json -show_format -show_streams`. */
export function parseProbe(json: unknown): ProbeResult {
  const data = json as {
    streams?: Record<string, unknown>[];
    format?: Record<string, unknown>;
  };
  const streams = Array.isArray(data?.streams) ? data.streams : [];
  const video = streams.find(
    (stream) =>
      stream.codec_type === 'video' &&
      (stream.disposition as { attached_pic?: number } | undefined)?.attached_pic !== 1,
  );
  if (!video) throw invalid('الملف لا يحوي مسار فيديو.');
  const audio = streams.find((stream) => stream.codec_type === 'audio');

  const rotation = rotationOf(video);
  const rawWidth = Number(video.width);
  const rawHeight = Number(video.height);
  if (!rawWidth || !rawHeight) throw invalid('تعذّرت قراءة أبعاد المقطع.');
  const swap = rotation === 90 || rotation === 270;
  const width = swap ? rawHeight : rawWidth;
  const height = swap ? rawWidth : rawHeight;

  const duration = Number(data.format?.duration ?? video.duration);
  if (!Number.isFinite(duration) || duration <= 0.5) {
    throw invalid('مدة المقطع غير صالحة أو أقصر من ثانية.');
  }
  if (duration > MAX_DURATION_SECONDS) {
    throw invalid('المقطع أطول من ست ساعات — قسّمه إلى دروس أقصر.');
  }
  if (Math.min(width, height) < MIN_SHORT_SIDE) {
    throw invalid(`دقة المقطع أقل من ${MIN_SHORT_SIDE}p.`);
  }
  if (Math.max(width, height) > MAX_SIDE) throw invalid('أبعاد المقطع أكبر من المدعوم.');

  const fps = parseRate(video.avg_frame_rate) || parseRate(video.r_frame_rate) || 30;
  const streamBitrate = Number(video.bit_rate);
  const formatBitrate = Number(data.format?.bit_rate);
  const audioBitrate = Number(audio?.bit_rate) || 0;
  const videoBitrate =
    Number.isFinite(streamBitrate) && streamBitrate > 0
      ? streamBitrate
      : Number.isFinite(formatBitrate) && formatBitrate > 0
        ? Math.max(0, formatBitrate - audioBitrate)
        : null;

  return {
    durationSeconds: duration,
    width,
    height,
    fps: Math.min(fps, 240),
    videoCodec: String(video.codec_name ?? 'unknown'),
    hasAudio: Boolean(audio),
    audioCodec: audio ? String(audio.codec_name ?? 'unknown') : null,
    videoBitrate: videoBitrate || null,
    formatName: String(data.format?.format_name ?? ''),
    rotation,
  };
}

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);

export function outputFps(probe: ProbeResult): number {
  return Math.min(MAX_OUTPUT_FPS, Math.round(probe.fps) || 30);
}

/**
 * الجودات التي تستحق الإنتاج لهذا المصدر.
 *
 * - المستهدفة التي لا تتجاوز الضلع الأقصر (ولا 1080).
 * - مصدرٌ أصغر من 360p يُنتج بدقّته وحدها.
 * - معدّل البت لا يتجاوز معدّل المصدر: تسجيل شاشة 1080p بـ900 ك.ب/ث لا
 *   يُرمَّز بـ5000 — الزيادة حشوٌ يدفع الطالب حزمته.
 * - وتُحذف جودةٌ لا يقلّ معدّلها عن ٨٠٪ ممّا فوقها: لا توفّر شيئاً على
 *   الشبكة البطيئة وتكلّف ترميزاً وتخزيناً.
 */
export function computeLadder(probe: ProbeResult, maxHeight = 1080): Rendition[] {
  const landscape = probe.width >= probe.height;
  const shortSide = Math.min(probe.width, probe.height);
  const longSide = Math.max(probe.width, probe.height);
  const sourceCap = probe.videoBitrate ? Math.ceil((probe.videoBitrate * 1.05) / 1000) : Infinity;

  const targets: number[] = TARGETS.filter((t) => t <= shortSide && t <= maxHeight);
  if (targets.length === 0) targets.push(Math.floor(shortSide / 2) * 2);

  const all = targets.map((target) => {
    const scaledLong = even((longSide * target) / shortSide);
    const width = landscape ? scaledLong : target;
    const height = landscape ? target : scaledLong;
    const base =
      BASE_KBPS[target] ?? Math.max(300, Math.round((800 * target * target) / (360 * 360)));
    const videoKbps = Math.max(200, Math.min(base, sourceCap));
    return {
      name: `${target}p`,
      width,
      height,
      videoKbps,
      maxrateKbps: Math.round(videoKbps * 1.07),
      bufsizeKbps: Math.round(videoKbps * 1.5),
    };
  });

  const kept: Rendition[] = [];
  for (const rendition of all) {
    const above = kept[kept.length - 1];
    if (!above || rendition.videoKbps <= above.videoKbps * 0.8) kept.push(rendition);
  }
  return kept;
}

export interface TranscodeArgs {
  input: string;
  outputDir: string;
  ladder: Rendition[];
  probe: ProbeResult;
  preset: string;
  threads: number;
}

/**
 * أمر FFmpeg واحد يُنتج كل الجودات: فكّ ترميز المصدر مرة واحدة ثم `split`.
 *
 * محاذاة الإطارات المفتاحية (`force_key_frames` كل ثانيتين، `sc_threshold 0`)
 * هي ما يجعل التبديل بين الجودات بلا قفزة: كل الجودات تبدأ أجزاءها عند
 * اللحظة نفسها. و`format=yuv420p` يحوّل مصادر 10-بت التي لا يشغّلها كثير
 * من الأجهزة.
 */
export function buildTranscodeArgs(args: TranscodeArgs): string[] {
  const { ladder, probe } = args;
  const fps = outputFps(probe);
  const gop = Math.max(1, Math.round(fps * KEYFRAME_SECONDS));
  // أي مصدر فوق ٣٠ (ومنه ٣٠٫٣ لتسجيلات الهاتف المتغيّرة) يُخفَّض؛ ٢٩٫٩٧ و٣٠ تمرّ كما هي.
  const fpsFilter = probe.fps > MAX_OUTPUT_FPS ? `fps=${MAX_OUTPUT_FPS},` : '';
  const split = ladder.map((_, i) => `[s${i}]`).join('');
  const chains = ladder
    .map(
      (r, i) =>
        `[s${i}]${fpsFilter}scale=${r.width}:${r.height}:flags=bicubic,setsar=1,format=yuv420p[v${i}]`,
    )
    .join(';');
  const filter = `[0:v:0]split=${ladder.length}${split};${chains}`;

  const out: string[] = [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-loglevel',
    'error',
    '-nostats',
    '-progress',
    'pipe:1',
    '-i',
    args.input,
    '-filter_complex',
    filter,
  ];
  ladder.forEach((_, i) => {
    out.push('-map', `[v${i}]`);
    if (probe.hasAudio) out.push('-map', '0:a:0');
  });
  out.push(
    '-c:v',
    'libx264',
    '-preset',
    args.preset,
    '-profile:v',
    'high',
    '-g',
    String(gop),
    '-keyint_min',
    String(gop),
    '-sc_threshold',
    '0',
    '-force_key_frames',
    `expr:gte(t,n_forced*${KEYFRAME_SECONDS})`,
  );
  ladder.forEach((r, i) => {
    out.push(
      `-b:v:${i}`,
      `${r.videoKbps}k`,
      `-maxrate:v:${i}`,
      `${r.maxrateKbps}k`,
      `-bufsize:v:${i}`,
      `${r.bufsizeKbps}k`,
    );
  });
  if (probe.hasAudio) {
    out.push('-c:a', 'aac', '-b:a', `${AUDIO_KBPS}k`, '-ac', '2', '-ar', '48000');
  }
  if (args.threads > 0) out.push('-threads', String(args.threads));
  const streamMap = ladder
    .map((r, i) => (probe.hasAudio ? `v:${i},a:${i},name:${r.name}` : `v:${i},name:${r.name}`))
    .join(' ');
  out.push(
    '-max_muxing_queue_size',
    '1024',
    '-f',
    'hls',
    '-hls_time',
    String(SEGMENT_SECONDS),
    '-hls_playlist_type',
    'vod',
    '-hls_segment_type',
    'fmp4',
    '-hls_flags',
    'independent_segments',
    '-hls_fmp4_init_filename',
    'init.mp4',
    '-hls_segment_filename',
    `${args.outputDir}/%v/seg_%05d.m4s`,
    '-master_pl_name',
    'master.m3u8',
    '-var_stream_map',
    streamMap,
    `${args.outputDir}/%v/index.m3u8`,
  );
  return out;
}

/** لحظة الصورة المصغّرة: ١٠٪ من المدة، بعد الثانية الأولى وقبل النهاية. */
export function thumbnailSeek(durationSeconds: number): number {
  const target = durationSeconds * 0.1;
  return Math.max(0, Math.min(Math.max(target, 1), durationSeconds - 0.5));
}

/**
 * صورة مصغّرة: يختار مرشّح `thumbnail` أكثر إطار تمثيلاً من ٥٠ بعد لحظة
 * البدء — لا أوّل إطار أسود بعد انتقال مشهد. الضلع الأطول ≤ 1280.
 */
export function buildThumbnailArgs(input: string, output: string, seek: number): string[] {
  return [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-loglevel',
    'error',
    '-ss',
    seek.toFixed(2),
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    "thumbnail=50,scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))'",
    '-q:v',
    '3',
    output,
  ];
}
