import { describe, expect, it } from "vitest";
import { ConnectionQuality } from "livekit-client";
import { RejoinBudget, ROOM_OPTIONS, SCREEN_SHARE_PUBLISH, connectionView, galleryGrid, qualityName, screenShareCapture } from "./roomMedia";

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
    expect(ROOM_OPTIONS.publishDefaults?.screenShareEncoding?.maxBitrate).toBe(2_500_000);
    // A low screen-share layer made adaptive stream serve 5 fps to normal stages (measured).
    expect(ROOM_OPTIONS.publishDefaults?.screenShareSimulcastLayers).toBeUndefined();
  });
  it("prioritizes readable text for screen sharing and only shares audio when chosen", () => {
    expect(screenShareCapture(false)).toMatchObject({ audio: false, contentHint: "detail", systemAudio: "exclude", selfBrowserSurface: "exclude" });
    expect(screenShareCapture(true)).toMatchObject({ audio: true, systemAudio: "include" });
    expect(SCREEN_SHARE_PUBLISH.degradationPreference).toBe("maintain-resolution");
  });
});
