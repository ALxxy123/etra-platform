import {
  AudioPresets,
  ConnectionQuality,
  ScreenSharePresets,
  VideoPresets,
  type RoomOptions,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
} from "livekit-client";

/**
 * Explicit media policy (livekit-client 2.23). Values are deliberate defaults for
 * long technical classes on a small self-hosted SFU; see docs/live-classroom-phase2.md.
 *
 * - Audio: browser-native echo cancellation, noise suppression and AGC. Voice
 *   isolation is requested but only applies where the browser implements it.
 *   Opus 48 kbps mono with DTX (silence costs ~nothing) and RED (redundancy that
 *   hides isolated packet loss on mobile networks).
 * - Camera: 720p capture with 180p/360p simulcast layers. Viewers receive only the
 *   layer their tile needs (adaptiveStream) and unused layers pause (dynacast).
 * - Screen share: 1080p @ 15 fps, ~2.5 Mbps, contentHint "detail" and
 *   maintain-resolution so code/text stays sharp; frame rate drops first under
 *   congestion. No screen-share simulcast layer: measured in the real-service run,
 *   adaptive stream selected a 720p@5 fps layer for normal stage sizes (5 fps
 *   code scrolling). One high layer is forwarded; the SFU drops frames, not text.
 */
export const ROOM_OPTIONS: RoomOptions = {
  adaptiveStream: true,
  dynacast: true,
  disconnectOnPageLeave: true,
  audioCaptureDefaults: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    voiceIsolation: true,
  },
  videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
  publishDefaults: {
    audioPreset: AudioPresets.music,
    dtx: true,
    red: true,
    simulcast: true,
    videoCodec: "vp8",
    videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
    screenShareEncoding: ScreenSharePresets.h1080fps15.encoding,
  },
};

export function screenShareCapture(withAudio: boolean): ScreenShareCaptureOptions {
  return {
    audio: withAudio,
    contentHint: "detail",
    resolution: ScreenSharePresets.h1080fps15.resolution,
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    systemAudio: withAudio ? "include" : "exclude",
    // Avoid echo when sharing a tab that plays the classroom itself.
    suppressLocalAudioPlayback: withAudio,
  };
}

export const SCREEN_SHARE_PUBLISH: TrackPublishOptions = {
  degradationPreference: "maintain-resolution",
};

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
