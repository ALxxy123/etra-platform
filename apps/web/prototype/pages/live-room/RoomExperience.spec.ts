import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomStatus } from "../../lib/liveClassroom";
import type { RoomApi } from "./roomApi";

const fixture = vi.hoisted(() => ({
  state: "connected",
  participants: [] as unknown[],
  canPlayAudio: true,
}));

vi.mock("@livekit/components-react", () => {
  const room = { on: () => room, off: () => room, remoteParticipants: new Map(), localParticipant: { connectionQuality: "excellent", getTrackPublication: () => undefined }, getActiveDevice: () => "default" };
  return {
    RoomAudioRenderer: () => createElement("audio", { "aria-label": "صوت الغرفة" }),
    useConnectionQualityIndicator: () => ({ quality: "excellent" }),
    useConnectionState: () => fixture.state,
    useDataChannel: () => ({}),
    useLocalParticipant: () => ({ localParticipant: { identity: "etra-me", isLocal: true }, isMicrophoneEnabled: false, isCameraEnabled: false, isScreenShareEnabled: false }),
    // No live permissions yet: the room falls back to the server status, as on first render.
    useLocalParticipantPermissions: () => undefined,
    useParticipantPermissions: () => undefined,
    useParticipants: () => fixture.participants,
    useRoomContext: () => room,
    useSpeakingParticipants: () => [],
    useStartAudio: () => ({ mergedProps: {}, canPlayAudio: fixture.canPlayAudio }),
    useTracks: () => [],
    useIsSpeaking: () => false,
    useIsMuted: () => true,
    isTrackReference: () => false,
    VideoTrack: () => createElement("video"),
  };
});

const { RoomExperience } = await import("./RoomExperience");
const { ConnectionTracker } = await import("./roomMedia");

const api = { kind: "CLASSROOM", guest: false, chat: () => new Promise(() => undefined), polls: () => new Promise(() => undefined) } as unknown as RoomApi;
const status = (overrides: Partial<RoomStatus>): RoomStatus => ({
  kind: "CLASSROOM",
  title: "مقدمة في الشبكات",
  state: "RUNNING",
  roomName: "room",
  canManage: false,
  canPublish: false,
  myRole: "student",
  hostName: "المرشد",
  ...overrides,
});
const render = (s: RoomStatus) =>
  renderToStaticMarkup(
    createElement(RoomExperience, { api, status: s, roomPath: "/live-classroom/x", onStatus: () => undefined, onLeave: () => undefined, onEndForAll: () => undefined, backLabel: "لوحتي", connection: new ConnectionTracker(), onConnectionEvent: () => undefined }),
  );

describe("Room experience permissions and states", () => {
  beforeEach(() => {
    fixture.state = "connected";
    fixture.participants = [];
    fixture.canPlayAudio = true;
  });

  it("gives subscribe-only students no capture or end controls, but raise-hand, chat and layout", () => {
    const html = render(status({}));
    expect(html).not.toContain("تشغيل الميكروفون");
    expect(html).not.toContain("تشغيل الكاميرا");
    expect(html).not.toContain("مشاركة الشاشة");
    expect(html).not.toContain("إنهاء");
    expect(html).toContain("رفع اليد");
    expect(html).toContain("المحادثة");
    expect(html).toContain("وضع التركيز");
    expect(html).toContain("ملء الشاشة");
    expect(html).toContain("صوت الغرفة");
  });

  it("gives the host capture controls and keeps 'leave' distinct from 'end for everyone'", () => {
    const html = render(status({ canManage: true, canPublish: true, myRole: "host" }));
    expect(html).toContain("تشغيل الميكروفون");
    expect(html).toContain("تشغيل الكاميرا");
    expect(html).not.toContain("رفع اليد");
    expect(html).toContain('aria-label="مغادرة"');
    // The destructive action lives behind the leave menu + a confirmation dialog.
    expect(html).not.toContain("إنهاء الفصل للجميع");
  });

  it.each([
    ["connecting", "جارٍ الاتصال…"],
    ["reconnecting", "جارٍ إعادة الاتصال"],
    ["disconnected", "غير متصل"],
  ])("announces %s in a polite live region", (state, label) => {
    fixture.state = state;
    const html = render(status({}));
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(label);
  });

  it("explains how to start blocked audio playback (autoplay policy)", () => {
    fixture.canPlayAudio = false;
    expect(render(status({}))).toContain("اضغط لتشغيل صوت الغرفة");
  });

  it("shows an honest waiting state instead of an empty video grid", () => {
    expect(render(status({}))).toContain("بانتظار بث المرشد");
  });

  it("escapes untrusted titles", () => {
    const html = render(status({ title: '<img src=x onerror="alert(1)">' }));
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });
});
