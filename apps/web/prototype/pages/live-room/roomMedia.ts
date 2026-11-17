import {
  AudioPresets,
  ConnectionQuality,
  ScreenSharePresets,
  VideoPreset,
  VideoPresets,
  type AudioCaptureOptions,
  type RoomOptions,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
  type VideoCaptureOptions,
} from "livekit-client";

/**
 * Explicit media policy (livekit-client 2.23). Values are deliberate defaults for
 * long technical classes on a small self-hosted SFU; see docs/live-classroom-phase2.md
 * and docs/live-classroom-media-quality.md.
 *
 * Every knob a presenter can change is a named profile below, so the join path,
 * a mid-session switch and the tests all read one table.
 */

// ── Audio ────────────────────────────────────────────────────────────────────

export type AudioProfile = "voice" | "studio";

/**
 * - voice (default): browser echo cancellation, noise suppression and AGC (voice
 *   isolation where the browser implements it), Opus 64 kbps with DTX and RED so
 *   speech stays intact through isolated packet loss on mobile networks.
 * - studio: "original sound" for a good USB/XLR microphone with headphones. All
 *   browser processing off (it colours a clean signal and pumps the noise floor),
 *   Opus 128 kbps, no DTX (no comfort-noise gaps), RED kept for resilience.
 */
export const AUDIO_PROFILES: Record<
  AudioProfile,
  { label: string; hint: string; capture: AudioCaptureOptions; publish: TrackPublishOptions }
> = {
  voice: {
    label: "صوت واضح (مستحسن)",
    hint: "يلغي الصدى ويكتم ضوضاء الخلفية ويضبط المستوى تلقائياً. مناسب لميكروفون اللابتوب والسماعات.",
    capture: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, voiceIsolation: true },
    publish: { audioPreset: { maxBitrate: 64_000 }, dtx: true, red: true },
  },
  studio: {
    label: "صوت أصلي (ميكروفون احترافي)",
    hint: "يوقف معالجة المتصفح ويرسل الصوت بجودة 128 kbps كما يلتقطه ميكروفونك. استخدم سماعة رأس، فلا إلغاء للصدى في هذا الوضع.",
    capture: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false },
    publish: { audioPreset: AudioPresets.musicHighQualityStereo, dtx: false, red: true },
  },
};

// ── Camera ───────────────────────────────────────────────────────────────────

export type CameraQuality = "saver" | "hd" | "fullhd";

/**
 * Camera ladders. Viewers receive only the layer their tile needs (adaptiveStream)
 * and unused layers pause (dynacast), so a higher top layer costs only the viewers
 * who actually display it large.
 */
export const CAMERA_QUALITIES: Record<
  CameraQuality,
  { label: string; hint: string; capture: VideoCaptureOptions; publish: TrackPublishOptions }
> = {
  saver: {
    label: "موفّرة 360p",
    hint: "لشبكة رفع ضعيفة أو جوال. أقل من نصف ميجابت.",
    capture: { resolution: VideoPresets.h360.resolution },
    publish: { videoEncoding: VideoPresets.h360.encoding, videoSimulcastLayers: [VideoPresets.h180] },
  },
  hd: {
    label: "عالية HD 720p (مستحسن)",
    hint: "توازن بين الوضوح والثبات. نحو 1.7 ميجابت رفع.",
    capture: { resolution: VideoPresets.h720.resolution },
    publish: { videoEncoding: VideoPresets.h720.encoding, videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360] },
  },
  fullhd: {
    label: "فائقة Full HD 1080p",
    hint: "لكاميرا جيدة وإنترنت رفع 5 ميجابت فأكثر. من يشاهد بنافذة صغيرة يستلم طبقة أصغر تلقائياً.",
    capture: { resolution: VideoPresets.h1080.resolution },
    publish: { videoEncoding: VideoPresets.h1080.encoding, videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h720] },
  },
};

// ── Screen share ─────────────────────────────────────────────────────────────

export type ShareMode = "detail" | "motion";

/**
 * Text/code share (1.70.0) — the default, and where "the share is blurry" came from:
 *
 * 1. **Resolution**: capture asked for 1080p, so a 2560×1440 or Retina laptop
 *    screen was downscaled by a third before encoding; small editor text lost
 *    detail no bitrate could restore. Capture now asks for up to 1440p; a
 *    smaller screen is sent at its own size (the constraint is a ceiling).
 * 2. **Codec**: VP8 spends its bits poorly on sharp glyph edges. VP9 has screen
 *    content tools and reaches the same sharpness at a fraction of the bitrate.
 *    `backupCodec: vp8` keeps every viewer covered: the SFU asks the presenter
 *    for a VP8 copy only if someone cannot decode VP9.
 * 3. **One spatial layer, three temporal** (`L1T3`, simulcast off): every viewer
 *    gets the full resolution; a congested one loses frames, never sharpness —
 *    the same rule as before (see the 960×540 note below), now with VP9.
 * 4. `contentHint: "text"` tells the browser encoder this is text, which
 *    prefers resolution over motion smoothness.
 */
export const SHARE_TEXT_PRESET = new VideoPreset(2560, 1440, 4_000_000, 15, "high");

export const SHARE_TEXT_PUBLISH: TrackPublishOptions = {
  videoCodec: "vp9",
  scalabilityMode: "L1T3",
  backupCodec: { codec: "vp8", encoding: { maxBitrate: 3_000_000, maxFramerate: 15 } },
  screenShareEncoding: SHARE_TEXT_PRESET.encoding,
  simulcast: false,
  degradationPreference: "maintain-resolution",
};

/**
 * - detail (default): 1080p @ 15 fps, ~2.5 Mbps cap, contentHint "detail",
 *   maintain-resolution, and **one** layer. With simulcast on and no explicit
 *   layers, livekit-client silently adds a half-resolution layer (960×540 for a
 *   1080p share) and adaptive stream serves it to any stage narrower than ~960 px.
 *   That is exactly the "960×540 @ 15 fps" the real-service run measured: soft
 *   code. One full layer is forwarded instead; under congestion frames drop, the
 *   text does not blur. (A 720p@5 fps layer was tried before: viewers got 5 fps.)
 * - motion: for playing a video or an animation. 720p @ 30 fps, ~2 Mbps,
 *   contentHint "motion", maintain-framerate, with the default half layer so weak
 *   viewers still get smooth playback.
 */
export const SHARE_MODES: Record<
  ShareMode,
  { label: string; hint: string; contentHint: "text" | "detail" | "motion"; preset: VideoPreset; publish: TrackPublishOptions }
> = {
  detail: {
    label: "نص وكود — أعلى وضوح",
    hint: "حتى 1440p بدقة شاشتك وترميز VP9؛ تنخفض سرعة الإطارات أولاً عند ضعف الشبكة ولا تتشوّش الكتابة.",
    contentHint: "text",
    preset: SHARE_TEXT_PRESET,
    publish: SHARE_TEXT_PUBLISH,
  },
  motion: {
    label: "فيديو وحركة — أعلى سلاسة",
    hint: "720p بـ30 إطاراً لعرض مقطع أو حركة. فعّل صوت التبويب إن كان للمقطع صوت.",
    contentHint: "motion",
    preset: ScreenSharePresets.h720fps30,
    publish: {
      screenShareEncoding: ScreenSharePresets.h720fps30.encoding,
      simulcast: true,
      degradationPreference: "maintain-framerate",
    },
  },
};

/** Tab/system audio is usually music or a video soundtrack: stereo, 128 kbps, no DTX. */
export const SCREEN_AUDIO_PUBLISH: TrackPublishOptions = {
  audioPreset: AudioPresets.musicHighQualityStereo,
  dtx: false,
  red: false,
};

export function screenShareCapture(withAudio: boolean, mode: ShareMode = "detail"): ScreenShareCaptureOptions {
  return {
    audio: withAudio,
    contentHint: SHARE_MODES[mode].contentHint,
    resolution: SHARE_MODES[mode].preset.resolution,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    systemAudio: withAudio ? "include" : "exclude",
    // Avoid echo when sharing a tab that plays the classroom itself.
    suppressLocalAudioPlayback: withAudio,
  };
}

export function screenSharePublish(mode: ShareMode = "detail"): TrackPublishOptions {
  return SHARE_MODES[mode].publish;
}

/** The original (text) policy, kept as a named export. */
export const SCREEN_SHARE_PUBLISH: TrackPublishOptions = SHARE_MODES.detail.publish;

// ── Receiving ────────────────────────────────────────────────────────────────

export type ReceiveMode = "auto" | "saver" | "audio";

export const RECEIVE_MODES: Record<ReceiveMode, { label: string; hint: string }> = {
  auto: { label: "تلقائي (مستحسن)", hint: "أعلى جودة تسمح بها شبكتك وحجم العرض." },
  saver: { label: "توفير البيانات", hint: "كاميرات المشاركين بأقل دقة، والشاشة المشتركة كما هي ليبقى النص مقروءاً." },
  audio: { label: "صوت فقط", hint: "يوقف استلام كل الفيديو. مناسب لشبكة جوال ضعيفة جداً." },
};

// ── Preferences ──────────────────────────────────────────────────────────────

export type MediaPrefs = {
  audioProfile: AudioProfile;
  cameraQuality: CameraQuality;
  shareMode: ShareMode;
  receiveMode: ReceiveMode;
  audioDeviceId?: string;
  videoDeviceId?: string;
  outputDeviceId?: string;
};

export const DEFAULT_PREFS: MediaPrefs = { audioProfile: "voice", cameraQuality: "hd", shareMode: "detail", receiveMode: "auto" };
const PREFS_KEY = "etra.room.media.v1";

function oneOf<T extends string>(value: unknown, allowed: Record<T, unknown>, fallback: T): T {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(allowed, value) ? (value as T) : fallback;
}
function storedDeviceId(value: unknown) {
  return typeof value === "string" && value.length > 0 && value.length <= 256 ? value : undefined;
}

/** Strict parse of stored preferences: unknown values fall back, never throw. */
export function parsePrefs(raw: string | null | undefined): MediaPrefs {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    data = {};
  }
  return {
    audioProfile: oneOf(data.audioProfile, AUDIO_PROFILES, DEFAULT_PREFS.audioProfile),
    cameraQuality: oneOf(data.cameraQuality, CAMERA_QUALITIES, DEFAULT_PREFS.cameraQuality),
    shareMode: oneOf(data.shareMode, SHARE_MODES, DEFAULT_PREFS.shareMode),
    receiveMode: oneOf(data.receiveMode, RECEIVE_MODES, DEFAULT_PREFS.receiveMode),
    audioDeviceId: storedDeviceId(data.audioDeviceId),
    videoDeviceId: storedDeviceId(data.videoDeviceId),
    outputDeviceId: storedDeviceId(data.outputDeviceId),
  };
}

/** Per-browser convenience only: storage may be unavailable (private mode, blocked). */
export function loadPrefs(): MediaPrefs {
  try {
    return parsePrefs(typeof localStorage === "undefined" ? null : localStorage.getItem(PREFS_KEY));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(patch: Partial<MediaPrefs>) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch {
    // Preferences are a convenience; the room works without them.
  }
}

/** Room options for the chosen profiles (the room is created once per connection). */
export function roomOptionsFor(prefs: Pick<MediaPrefs, "audioProfile" | "cameraQuality">): RoomOptions {
  const audio = AUDIO_PROFILES[prefs.audioProfile];
  const camera = CAMERA_QUALITIES[prefs.cameraQuality];
  return {
    adaptiveStream: true,
    dynacast: true,
    disconnectOnPageLeave: true,
    audioCaptureDefaults: { ...audio.capture },
    videoCaptureDefaults: { ...camera.capture },
    publishDefaults: {
      ...audio.publish,
      ...camera.publish,
      simulcast: true,
      videoCodec: "vp8",
      screenShareEncoding: SHARE_MODES.detail.publish.screenShareEncoding,
    },
  };
}

export const ROOM_OPTIONS: RoomOptions = roomOptionsFor(DEFAULT_PREFS);

// ── Diagnostics helpers ──────────────────────────────────────────────────────

/**
 * "You are talking while muted": true once speech-level input has been heard for
 * ~1 s within a 1.5 s window, then quiet for a cooldown so it never nags.
 */
export class MutedSpeechDetector {
  private loud: number[] = [];
  private lastAlert = -Infinity;
  constructor(
    private readonly threshold = 0.02, // RMS ≈ −34 dBFS, after browser noise suppression
    private readonly needMs = 1_000,
    private readonly windowMs = 1_500,
    private readonly cooldownMs = 45_000,
    private readonly stepMs = 100,
  ) {}
  push(level: number, now: number) {
    this.loud = this.loud.filter((t) => now - t < this.windowMs);
    if (level >= this.threshold) this.loud.push(now);
    if (this.loud.length * this.stepMs >= this.needMs && now - this.lastAlert >= this.cooldownMs) {
      this.lastAlert = now;
      this.loud = [];
      return true;
    }
    return false;
  }
}

export function rms(samples: Float32Array) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/** kbps between two byte counters (timestamps in ms), or undefined when unknown. */
export function kbps(prevBytes: number | undefined, prevAt: number | undefined, bytes: number | undefined, at: number) {
  if (prevBytes == null || prevAt == null || bytes == null || at <= prevAt || bytes < prevBytes) return undefined;
  return Math.round(((bytes - prevBytes) * 8) / (at - prevAt));
}

export function limitationLabel(reason: string | undefined) {
  switch (reason) {
    case "bandwidth":
      return "مقيّدة بسرعة الرفع";
    case "cpu":
      return "مقيّدة بالمعالج — أغلق البرامج الثقيلة أو اخفض دقة الكاميرا";
    case "other":
      return "مقيّدة من المتصفح";
    default:
      return "بلا قيود";
  }
}

/** Browser capability probes, evaluated lazily (SSR/export safe). */
export function mediaSupport() {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const md = nav?.mediaDevices;
  const audioEl = typeof HTMLMediaElement === "undefined" ? undefined : HTMLMediaElement.prototype;
  return {
    webrtc: typeof RTCPeerConnection !== "undefined",
    capture: typeof md?.getUserMedia === "function",
    screenShare: typeof md?.getDisplayMedia === "function",
    outputSelection: !!audioEl && "setSinkId" in audioEl,
    pictureInPicture: typeof document !== "undefined" && (document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled === true,
  };
}

export type ConnectionView =
  | { tone: "ok"; label: "متصل" }
  | { tone: "warn"; label: string }
  | { tone: "bad"; label: string }
  | { tone: "idle"; label: string };

/**
 * One honest label: "connected" is shown only when signalling is up AND, for a
 * viewer, the expected media is actually arriving and the link is not degraded.
 */
export function connectionView(input: {
  state: string;
  quality: ConnectionQuality;
  expectingMedia: boolean;
  mediaArriving: boolean;
}): ConnectionView {
  switch (input.state) {
    case "connecting":
      return { tone: "idle", label: "جارٍ الاتصال…" };
    case "reconnecting":
    case "signalReconnecting":
      return { tone: "warn", label: "انقطع الاتصال مؤقتاً — جارٍ إعادة الاتصال…" };
    case "connected":
      break;
    default:
      return { tone: "bad", label: "غير متصل" };
  }
  if (input.quality === ConnectionQuality.Lost) return { tone: "bad", label: "الاتصال متوقف — جارٍ المحاولة" };
  if (input.quality === ConnectionQuality.Poor) return { tone: "warn", label: "اتصال ضعيف — قد تنخفض الجودة" };
  if (input.expectingMedia && !input.mediaArriving) return { tone: "warn", label: "متصل — لا يصل بث حالياً" };
  return { tone: "ok", label: "متصل" };
}

export function qualityName(quality: ConnectionQuality): "excellent" | "good" | "poor" | "lost" | "unknown" {
  switch (quality) {
    case ConnectionQuality.Excellent:
      return "excellent";
    case ConnectionQuality.Good:
      return "good";
    case ConnectionQuality.Poor:
      return "poor";
    case ConnectionQuality.Lost:
      return "lost";
    default:
      return "unknown";
  }
}

export type LayoutMode = "auto" | "speaker" | "gallery";

/** Grid geometry for N tiles in a W×H stage at 16:9, maximizing tile area. */
export function galleryGrid(count: number, width: number, height: number) {
  if (count <= 0 || width <= 0 || height <= 0) return { columns: 1, rows: 1 };
  let best = { columns: 1, rows: count, area: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const tileW = width / columns;
    const tileH = height / rows;
    const w = Math.min(tileW, (tileH * 16) / 9);
    const area = w * ((w * 9) / 16);
    // Equal area: prefer more columns on landscape stages, fewer on portrait.
    const tie = Math.abs(area - best.area) < 1e-6;
    if (area > best.area + 1e-6 || (tie && width >= height)) best = { columns, rows, area };
  }
  return { columns: best.columns, rows: best.rows };
}

/**
 * One page visit's view of its media-server connection. It outlives each
 * <LiveKitRoom> (a rejoin remounts the room), so a drop that ends in a fresh
 * connection is still measured from the moment it began, and the reconnect
 * count keeps adding up instead of restarting at zero with every new session.
 */
export class ConnectionTracker {
  private since: number | null = null;
  private reason: string | undefined;
  reconnects = 0;

  /** The connection is gone or degraded; the first loss of an outage sets its start. */
  lost(reason?: string, now = Date.now()) {
    if (this.since == null) this.since = now;
    if (reason) this.reason = reason;
  }

  /** The SDK began recovering on its own. */
  reconnecting(now = Date.now()) {
    this.reconnects += 1;
    this.lost(undefined, now);
  }

  /** Back in the room: how long it took and the last reason seen, or null if nothing was lost. */
  back(now = Date.now()): { downMs: number; reason?: string } | null {
    if (this.since == null) return null;
    const result = { downMs: Math.max(0, Math.round(now - this.since)), ...(this.reason ? { reason: this.reason } : {}) };
    this.since = null;
    this.reason = undefined;
    return result;
  }
}

/** Bounded reconnect budget: never an infinite loop of automatic re-admissions. */
export class RejoinBudget {
  private attempts: number[] = [];
  constructor(
    private readonly max = 3,
    private readonly windowMs = 120_000,
  ) {}
  take(now = Date.now()) {
    this.attempts = this.attempts.filter((t) => now - t < this.windowMs);
    if (this.attempts.length >= this.max) return false;
    this.attempts.push(now);
    return true;
  }
}
