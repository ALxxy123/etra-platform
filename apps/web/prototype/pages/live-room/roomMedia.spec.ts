import { describe, expect, it } from "vitest";
import { ConnectionQuality } from "livekit-client";
import {
  AUDIO_PROFILES,
  CAMERA_QUALITIES,
  ConnectionTracker,
  DEFAULT_PREFS,
  MutedSpeechDetector,
  RejoinBudget,
  ROOM_OPTIONS,
  SCREEN_AUDIO_PUBLISH,
  SCREEN_SHARE_PUBLISH,
  connectionView,
  galleryGrid,
  kbps,
  limitationLabel,
  parsePrefs,
  qualityName,
  rms,
  roomOptionsFor,
  screenShareCapture,
  screenSharePublish,
} from "./roomMedia";

describe("Honest connection state", () => {
  const base = { quality: ConnectionQuality.Excellent, expectingMedia: false, mediaArriving: false };
  it("never says connected while signalling is down or recovering", () => {
    expect(connectionView({ ...base, state: "connecting" }).label).toBe("جارٍ الاتصال…");
    expect(connectionView({ ...base, state: "reconnecting" }).tone).toBe("warn");
    expect(connectionView({ ...base, state: "signalReconnecting" }).label).toContain("جارٍ إعادة الاتصال");
    expect(connectionView({ ...base, state: "disconnected" })).toEqual({ tone: "bad", label: "غير متصل" });
  });
  it("reports a degraded link and missing media instead of a false 'connected'", () => {
    expect(connectionView({ ...base, state: "connected", quality: ConnectionQuality.Poor }).tone).toBe("warn");
    expect(connectionView({ ...base, state: "connected", quality: ConnectionQuality.Lost }).tone).toBe("bad");
    expect(connectionView({ ...base, state: "connected", expectingMedia: true, mediaArriving: false }).label).toBe("متصل — لا يصل بث حالياً");
    expect(connectionView({ ...base, state: "connected", expectingMedia: true, mediaArriving: true })).toEqual({ tone: "ok", label: "متصل" });
  });
  it("maps SDK qualities to bounded telemetry names", () => {
    expect(qualityName(ConnectionQuality.Excellent)).toBe("excellent");
    expect(qualityName(ConnectionQuality.Unknown)).toBe("unknown");
  });
});

describe("Gallery layout", () => {
  it.each([
    [2, 1600, 900, 2, 1],
    [5, 1600, 900, 3, 2],
    [10, 1600, 900, 4, 3],
    [20, 1600, 900, 5, 4],
    [5, 390, 700, 1, 5],
  ])("fits %i tiles in %ix%i as %i×%i", (count, width, height, columns, rows) => {
    expect(galleryGrid(count, width, height)).toEqual({ columns, rows });
  });
  it("degrades safely before the stage has been measured", () => {
    expect(galleryGrid(4, 0, 0)).toEqual({ columns: 1, rows: 1 });
  });
});

describe("Automatic re-admission", () => {
  it("is bounded: no infinite reconnection loop", () => {
    const budget = new RejoinBudget(3, 120_000);
    expect([budget.take(0), budget.take(1), budget.take(2), budget.take(3)]).toEqual([true, true, true, false]);
    expect(budget.take(120_001)).toBe(true);
  });
});

describe("Media policy", () => {
  it("uses adaptive stream, dynacast, simulcast and browser audio processing", () => {
    expect(ROOM_OPTIONS).toMatchObject({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      publishDefaults: { simulcast: true, dtx: true, red: true },
    });
    expect(ROOM_OPTIONS.publishDefaults?.screenShareEncoding?.maxBitrate).toBe(4_000_000);
    // A low screen-share layer made adaptive stream serve 5 fps to normal stages (measured).
    expect(ROOM_OPTIONS.publishDefaults?.screenShareSimulcastLayers).toBeUndefined();
  });
  it("prioritizes readable text for screen sharing and only shares audio when chosen", () => {
    expect(screenShareCapture(false)).toMatchObject({ audio: false, contentHint: "text", systemAudio: "exclude", selfBrowserSurface: "exclude" });
    expect(screenShareCapture(true)).toMatchObject({ audio: true, systemAudio: "include" });
    expect(SCREEN_SHARE_PUBLISH.degradationPreference).toBe("maintain-resolution");
  });
});

describe("Screen share modes", () => {
  it("text mode captures up to 1440p and sends one full layer (no hidden 960×540 layer for normal stages)", () => {
    expect(screenShareCapture(false, "detail")).toMatchObject({ contentHint: "text", resolution: { width: 2560, height: 1440, frameRate: 15 } });
    expect(screenSharePublish("detail")).toMatchObject({ simulcast: false, degradationPreference: "maintain-resolution" });
    expect(screenSharePublish("detail").screenShareEncoding?.maxBitrate).toBe(4_000_000);
    expect(screenSharePublish("detail").screenShareSimulcastLayers).toBeUndefined();
  });
  it("text mode encodes VP9 with a single spatial layer and a VP8 backup for any viewer that needs it", () => {
    const publish = screenSharePublish("detail");
    expect(publish.videoCodec).toBe("vp9");
    // L1T3: one full-resolution layer; a weak viewer drops frames, never sharpness.
    expect(publish.scalabilityMode).toBe("L1T3");
    expect(publish.backupCodec).toMatchObject({ codec: "vp8" });
  });
  it("motion mode favours smoothness for videos and keeps a fallback layer", () => {
    expect(screenShareCapture(true, "motion")).toMatchObject({ contentHint: "motion", resolution: { width: 1280, height: 720, frameRate: 30 } });
    expect(screenSharePublish("motion")).toMatchObject({ simulcast: true, degradationPreference: "maintain-framerate" });
    expect(screenSharePublish("motion").screenShareEncoding?.maxFramerate).toBe(30);
  });
  it("tab/system audio is published as stereo music quality, without DTX", () => {
    expect(SCREEN_AUDIO_PUBLISH).toMatchObject({ dtx: false, audioPreset: { maxBitrate: 128_000 } });
  });
});

describe("Audio profiles", () => {
  it("voice keeps browser processing and resilient speech settings", () => {
    expect(AUDIO_PROFILES.voice.capture).toMatchObject({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    expect(AUDIO_PROFILES.voice.publish).toMatchObject({ dtx: true, red: true, audioPreset: { maxBitrate: 64_000 } });
  });
  it("studio sends the microphone untouched at 128 kbps without DTX gaps", () => {
    expect(AUDIO_PROFILES.studio.capture).toEqual({ echoCancellation: false, noiseSuppression: false, autoGainControl: false, voiceIsolation: false });
    expect(AUDIO_PROFILES.studio.publish).toMatchObject({ dtx: false, red: true, audioPreset: { maxBitrate: 128_000 } });
  });
});

describe("Camera ladders", () => {
  it.each([
    ["saver", 640, 360, [320]],
    ["hd", 1280, 720, [320, 640]],
    ["fullhd", 1920, 1080, [320, 1280]],
  ] as const)("%s captures %ix%i with lower simulcast layers", (quality, width, height, layers) => {
    const ladder = CAMERA_QUALITIES[quality];
    expect(ladder.capture.resolution).toMatchObject({ width, height });
    expect(ladder.publish.videoSimulcastLayers?.map((l) => l.width)).toEqual(layers);
    expect(ladder.publish.videoEncoding?.maxBitrate).toBeGreaterThan(0);
  });
  it("room options merge the chosen profiles over the shared policy", () => {
    const options = roomOptionsFor({ audioProfile: "studio", cameraQuality: "fullhd" });
    expect(options).toMatchObject({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { echoCancellation: false, noiseSuppression: false },
      videoCaptureDefaults: { resolution: { width: 1920, height: 1080 } },
      publishDefaults: { dtx: false, simulcast: true, videoCodec: "vp8", videoEncoding: { maxBitrate: 3_000_000 } },
    });
    expect(roomOptionsFor(DEFAULT_PREFS)).toEqual(ROOM_OPTIONS);
  });
});

describe("Stored preferences", () => {
  it("falls back safely on missing, corrupt or foreign values", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{not json")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("[1,2]")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ audioProfile: "loud", cameraQuality: "4k", shareMode: 3, receiveMode: "toString" }))).toEqual(DEFAULT_PREFS);
  });
  it("keeps valid choices and bounded device ids", () => {
    const prefs = parsePrefs(JSON.stringify({ audioProfile: "studio", cameraQuality: "fullhd", shareMode: "motion", receiveMode: "audio", audioDeviceId: "mic-1", videoDeviceId: "x".repeat(300), outputDeviceId: "" }));
    expect(prefs).toEqual({ audioProfile: "studio", cameraQuality: "fullhd", shareMode: "motion", receiveMode: "audio", audioDeviceId: "mic-1", videoDeviceId: undefined, outputDeviceId: undefined });
  });
});

describe("Talking while muted", () => {
  const feed = (detector: MutedSpeechDetector, level: number, fromMs: number, toMs: number) => {
    let fired = 0;
    for (let t = fromMs; t < toMs; t += 100) if (detector.push(level, t)) fired++;
    return fired;
  };
  it("fires after about a second of speech, not for a cough or background hum", () => {
    expect(feed(new MutedSpeechDetector(), 0.005, 0, 5_000)).toBe(0); // quiet room
    expect(feed(new MutedSpeechDetector(), 0.1, 0, 400)).toBe(0); // short burst
    expect(feed(new MutedSpeechDetector(), 0.1, 0, 1_200)).toBe(1);
  });
  it("does not nag: one alert per cooldown", () => {
    const detector = new MutedSpeechDetector();
    expect(feed(detector, 0.1, 0, 30_000)).toBe(1);
    expect(feed(detector, 0.1, 46_000, 48_000)).toBe(1);
  });
  it("measures RMS level", () => {
    expect(rms(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rms(new Float32Array(0))).toBe(0);
  });
});

describe("Diagnostics", () => {
  it("computes kbps only from a valid previous sample", () => {
    expect(kbps(0, 0, 250_000, 2_000)).toBe(1_000);
    expect(kbps(undefined, undefined, 10, 1)).toBeUndefined();
    expect(kbps(500, 1_000, 100, 2_000)).toBeUndefined(); // counter reset
  });
  it("explains why outgoing quality is limited", () => {
    expect(limitationLabel("cpu")).toContain("المعالج");
    expect(limitationLabel("bandwidth")).toContain("الرفع");
    expect(limitationLabel("none")).toBe("بلا قيود");
  });
});

describe("connection tracker", () => {
  it("measures an outage from its first loss to the return, across a full rejoin", () => {
    const tracker = new ConnectionTracker();
    expect(tracker.back(1_000)).toBeNull();
    tracker.reconnecting(10_000); // SDK starts recovering
    tracker.lost("SIGNAL_CLOSE", 40_000); // SDK gives up; the page re-admits
    expect(tracker.back(51_000)).toEqual({ downMs: 41_000, reason: "SIGNAL_CLOSE" });
    expect(tracker.back(52_000)).toBeNull();
  });

  it("keeps counting reconnects for the whole visit", () => {
    const tracker = new ConnectionTracker();
    tracker.reconnecting(1);
    tracker.back(2);
    tracker.reconnecting(3);
    expect(tracker.reconnects).toBe(2);
  });
});
