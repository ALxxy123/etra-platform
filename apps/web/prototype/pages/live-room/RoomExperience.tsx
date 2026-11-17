// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RoomAudioRenderer,
  useConnectionQualityIndicator,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useLocalParticipantPermissions,
  useParticipants,
  useRoomContext,
  useSpeakingParticipants,
  useStartAudio,
  useTracks,
} from "@livekit/components-react";
import {
  ConnectionQuality,
  MediaDeviceFailure,
  Room,
  RoomEvent,
  Track,
  type LocalAudioTrack,
  type LocalTrackPublication,
  type Participant,
  type RemoteTrackPublication,
  type TrackPublication,
} from "livekit-client";
import {
  ChevronUp,
  Expand,
  Focus,
  Hand,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Minimize,
  Monitor,
  MonitorOff,
  PhoneOff,
  Settings2,
  Users,
  Video,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import type { ChatMessage, RaisedHand, RoomGrant, RoomPoll, RoomStatus } from "../../lib/liveClassroom";
import { mergePoll } from "./RoomPolls";
import { SOURCE_SCREEN_SHARE } from "./RoomPanels";
import { backendErrorMessage } from "../../lib/backendClient";
import {
  enterNativeFullscreen,
  exitNativeFullscreen,
  FULLSCREEN_CHANGE_EVENTS,
  nativeFullscreenElement,
} from "../../lib/elementFullscreen";
import type { ConnectionEvent, RoomApi } from "./roomApi";
import { RoomStage } from "./RoomStage";
import { ChatPanel, ParticipantsPanel } from "./RoomPanels";
import { deviceFailureMessage } from "./PreJoin";
import { ParticipantAvatar, avatarOf } from "./ParticipantAvatar";
import { RoomInvite, canShareMeeting } from "./RoomInvite";
import { Choice, RoomSettings } from "./RoomSettings";
import {
  applyAudioProfile,
  applyCameraQuality,
  enableCamera,
  enableMicrophone,
  startScreenShare,
  useMutedSpeechHint,
  useReceiveMode,
} from "./roomControls";
import {
  SHARE_MODES,
  connectionView,
  loadPrefs,
  mediaSupport,
  qualityName,
  savePrefs,
  type AudioProfile,
  type CameraQuality,
  type ConnectionTracker,
  type LayoutMode,
  type MediaPrefs,
} from "./roomMedia";

type ToastPerson = { name: string; avatar: string | null; key: string };
type Toast = { id: number; text: string; tone: "info" | "warn"; person?: ToastPerson };
type RoomEventPayload =
  | { type: "chat"; message: ChatMessage }
  | { type: "chat-update"; message: ChatMessage }
  | { type: "chat-delete"; id: string }
  | { type: "hand"; identity: string; name: string | null; raised: boolean }
  | { type: "notice"; text: string }
  | { type: "poll"; poll: RoomPoll }
  | { type: "grant"; identity: string; name: string; speak: boolean; share: boolean; by: string };

const decoder = new TextDecoder();

function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const notify = useCallback((text: string, tone: "info" | "warn" = "info", person?: ToastPerson) => {
    const id = ++seq.current;
    setToasts((list) => [...list.slice(-3), { id, text, tone, ...(person ? { person } : {}) }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), tone === "warn" ? 7_000 : 4_500);
  }, []);
  return { toasts, notify, dismiss: (id: number) => setToasts((list) => list.filter((t) => t.id !== id)) };
}

/** Bounded client-reported quality sample every 30 s (server also rate-limits). */
function useTelemetry(api: RoomApi, connection: ConnectionTracker) {
  const room = useRoomContext();
  const state = useConnectionState();
  useEffect(() => {
    if (state !== "connected") return;
    let last = new Map<string, { lost: number; received: number }>();
    const sample = async () => {
      let lost = 0;
      let received = 0;
      const jitters: number[] = [];
      const next = new Map<string, { lost: number; received: number }>();
      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.trackPublications.values()) {
          const track = (publication as RemoteTrackPublication).track;
          if (!track || !("getReceiverStats" in track)) continue;
          const stats = await (track as { getReceiverStats(): Promise<{ packetsLost?: number; packetsReceived?: number; jitter?: number } | undefined> }).getReceiverStats();
          if (!stats) continue;
          const prev = last.get(publication.trackSid);
          const l = stats.packetsLost ?? 0;
          const r = stats.packetsReceived ?? 0;
          next.set(publication.trackSid, { lost: l, received: r });
          if (prev) {
            lost += Math.max(0, l - prev.lost);
            received += Math.max(0, r - prev.received);
          }
          if (typeof stats.jitter === "number") jitters.push(stats.jitter * 1000);
        }
      }
      let rttMs: number | undefined;
      const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone) as LocalTrackPublication | undefined;
      const audio = mic?.audioTrack as { getSenderStats?: () => Promise<{ roundTripTime?: number } | undefined> } | undefined;
      const sender = await audio?.getSenderStats?.().catch(() => undefined);
      if (sender?.roundTripTime != null) rttMs = sender.roundTripTime * 1000;
      last = next;
      await api
        .telemetry({
          quality: qualityName(room.localParticipant.connectionQuality),
          packetLossPct: lost + received > 0 ? Math.round((lost / (lost + received)) * 1000) / 10 : undefined,
          jitterMs: jitters.length ? Math.round(jitters.reduce((a, b) => a + b, 0) / jitters.length) : undefined,
          rttMs: rttMs != null ? Math.round(rttMs) : undefined,
          reconnects: connection.reconnects,
        })
        .catch(() => undefined);
    };
    const first = setTimeout(() => void sample(), 20_000);
    const timer = setInterval(() => void sample(), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [api, room, state, connection]);
}

function ToolButton({
  label,
  active,
  danger,
  off,
  onClick,
  children,
  badge,
  disabled,
  pressed,
}: {
  label: string;
  active?: boolean;
  danger?: boolean;
  off?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  badge?: number | string;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className={`room-tool ${active ? "room-tool--active" : ""} ${danger ? "room-tool--danger" : ""} ${off ? "room-tool--off" : ""}`}
      onClick={(event) => {
        // A mouse/touch click should not leave focus on the button (Space would then
        // press it instead of push-to-talk); keyboard activation keeps focus.
        if (event.detail > 0) event.currentTarget.blur();
        onClick();
      }}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
    >
      {children}
      <span className="room-tool__label">{label}</span>
      {badge ? <span className="room-tool__badge">{badge}</span> : null}
    </button>
  );
}

function isInteractive(target: HTMLElement | null) {
  if (!target || target === document.body) return false;
  if (target.isContentEditable) return true;
  if (["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "SUMMARY"].includes(target.tagName)) return true;
  return !!target.closest?.('[role="tab"],[role="radio"],[role="menuitem"],[role="menuitemradio"],[role="dialog"]');
}

export function RoomExperience({
  api,
  status,
  roomPath,
  onStatus,
  onLeave,
  onEndForAll,
  backLabel,
  onPrefs,
  connection,
  onConnectionEvent,
}: {
  api: RoomApi;
  status: RoomStatus;
  roomPath: string;
  onStatus: (status: RoomStatus) => void;
  onLeave: () => void;
  onEndForAll: () => void;
  backLabel: string;
  onPrefs?: (patch: Partial<MediaPrefs>) => void;
  /** Page-level connection history: outlives this component across rejoins. */
  connection: ConnectionTracker;
  onConnectionEvent: (event: ConnectionEvent) => void;
}) {
  const room = useRoomContext();
  const state = useConnectionState();
  const participants = useParticipants();
  // "Your meeting's ready": an admin who opens a meeting alone gets the link at
  // once. Dismissed for good (this tab) by closing it or when someone joins.
  const readyKey = `etra-meet-ready-${status.id ?? ""}`;
  const [readyDismissed, setReadyDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(readyKey) === "1";
    } catch {
      return false;
    }
  });
  const dismissReady = useCallback(() => {
    setReadyDismissed(true);
    try {
      sessionStorage.setItem(readyKey, "1");
    } catch {
      // Storage unavailable (private mode): the card simply returns next visit.
    }
  }, [readyKey]);
  const showReady = canShareMeeting(status, api.kind) && !readyDismissed && participants.length <= 1;
  useEffect(() => {
    if (participants.length > 1 && !readyDismissed) dismissReady();
  }, [participants.length, readyDismissed, dismissReady]);
  const speakers = useSpeakingParticipants();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled, microphoneTrack } = useLocalParticipant();
  // Live SFU permissions: a host granting or withdrawing a right applies at once,
  // without a reconnect. Before the first update, the server status decides.
  const livePermissions = useLocalParticipantPermissions();
  const canPublishNow = livePermissions ? livePermissions.canPublish : status.canPublish;
  const liveSources = livePermissions?.canPublishSources ?? [];
  const { quality } = useConnectionQualityIndicator({ participant: localParticipant });
  const { mergedProps: startAudioProps, canPlayAudio } = useStartAudio({ room, props: {} });
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { updateOnlyOn: [RoomEvent.ActiveSpeakersChanged, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished, RoomEvent.TrackStreamStateChanged], onlySubscribed: false },
  );
  const { toasts, notify, dismiss } = useToasts();
  const shell = useRef<HTMLDivElement>(null);
  const selfMute = useRef(false);

  const [panel, setPanel] = useState<"people" | "chat" | null>(() =>
    typeof window !== "undefined" && window.innerWidth >= 1100 ? "people" : null,
  );
  const [mode, setMode] = useState<LayoutMode>("auto");
  const [focus, setFocus] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [menu, setMenu] = useState<"layout" | "settings" | "leave" | "share" | null>(null);
  const [shareAudio, setShareAudio] = useState(false);
  const [prefs, setPrefs] = useState<MediaPrefs>(() => loadPrefs());
  const [switching, setSwitching] = useState(false);
  const [talking, setTalking] = useState(false); // push-to-talk held
  const pushToTalk = useRef(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const micOnRef = useRef(isMicrophoneEnabled);
  micOnRef.current = isMicrophoneEnabled;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [polls, setPolls] = useState<RoomPoll[]>([]);
  const onPoll = useCallback((poll: RoomPoll) => setPolls((list) => mergePoll(list, poll)), []);
  const pollsRef = useRef(polls);
  pollsRef.current = polls;
  // My last known grant, to tell "granted" from "withdrawn" in the toast.
  const myGrant = useRef<RoomGrant>(status.myGrant ?? { speak: false, share: false });
  const [hands, setHands] = useState<Map<string, RaisedHand>>(new Map());
  const [chatEnabled, setChatEnabled] = useState(status.chatEnabled ?? true);
  const [unread, setUnread] = useState(0);
  const panelRef = useRef(panel);
  panelRef.current = panel;

  useTelemetry(api, connection);
  useReceiveMode(room, prefs.receiveMode);

  const updatePrefs = useCallback(
    (patch: Partial<MediaPrefs>) => {
      setPrefs((current) => ({ ...current, ...patch }));
      if (onPrefs) onPrefs(patch);
      else savePrefs(patch);
    },
    [onPrefs],
  );

  useMutedSpeechHint(
    canPublishNow ? (microphoneTrack?.track as LocalAudioTrack | undefined) : undefined,
    !isMicrophoneEnabled,
    () => notify("يبدو أنك تتحدث والميكروفون مكتوم. اضغط زر الميكروفون أو Ctrl+D، أو اضغط مطولاً على المسافة للتحدث.", "warn"),
  );

  // A link that stays poor gets one concrete suggestion per session.
  const suggested = useRef(false);
  useEffect(() => {
    if (quality !== ConnectionQuality.Poor || suggested.current || prefs.receiveMode !== "auto") return;
    const timer = setTimeout(() => {
      suggested.current = true;
      notify(
        canPublishNow
          ? "الاتصال ضعيف منذ مدة. من «الإعدادات» اختر دقة كاميرا «موفّرة» أو «توفير البيانات» في الاستقبال."
          : "الاتصال ضعيف منذ مدة. من «الإعدادات ← الاستقبال» اختر «توفير البيانات» أو «صوت فقط».",
        "warn",
      );
    }, 15_000);
    return () => clearTimeout(timer);
  }, [quality, prefs.receiveMode, canPublishNow, notify]);

  async function switchAudioProfile(profile: AudioProfile) {
    updatePrefs({ audioProfile: profile });
    setSwitching(true);
    try {
      await applyAudioProfile(room, profile);
      notify(profile === "studio" ? "فُعّل الصوت الأصلي. استخدم سماعة رأس لتجنّب الصدى." : "فُعّل الصوت الواضح مع كتم الضوضاء.");
    } catch (error) {
      notify(deviceFailureMessage(error, "audio"), "warn");
    } finally {
      setSwitching(false);
    }
  }

  async function switchCameraQuality(quality: CameraQuality) {
    updatePrefs({ cameraQuality: quality });
    setSwitching(true);
    try {
      await applyCameraQuality(room, quality);
    } catch (error) {
      notify(deviceFailureMessage(error, "video"), "warn");
    } finally {
      setSwitching(false);
    }
  }

  // Chat/hand history once per connection (and again after a reconnect).
  useEffect(() => {
    if (state !== "connected") return;
    let active = true;
    api
      .chat()
      .then((data) => {
        if (!active) return;
        setMessages(data.messages);
        setChatEnabled(data.chatEnabled);
        setHands(new Map(data.hands.map((h) => [h.identity, h])));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, state]);

  // Polls once per connection (and after a reconnect), like the chat history.
  useEffect(() => {
    if (state !== "connected") return;
    let active = true;
    api
      .polls()
      .then((list) => active && setPolls(list))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api, state]);

  // Server-originated events (the server authorized and persisted them first).
  useDataChannel("etra.room", (packet) => {
    if (packet.from && packet.from.identity) return; // only the server may emit these
    let event: RoomEventPayload;
    try {
      event = JSON.parse(decoder.decode(packet.payload)) as RoomEventPayload;
    } catch {
      return;
    }
    switch (event.type) {
      case "chat":
        setMessages((list) => (list.some((m) => m.id === event.message.id) ? list : [...list.slice(-199), event.message]));
        if (panelRef.current !== "chat") setUnread((n) => n + 1);
        if (event.message.kind === "ANNOUNCEMENT") notify(`إعلان: ${event.message.body}`);
        break;
      case "chat-update":
        setMessages((list) => list.map((m) => (m.id === event.message.id ? event.message : m)));
        break;
      case "chat-delete":
        setMessages((list) => list.filter((m) => m.id !== event.id));
        break;
      case "hand":
        setHands((map) => {
          const next = new Map(map);
          if (event.raised) next.set(event.identity, { identity: event.identity, name: event.name ?? "مشارك", raisedAt: new Date().toISOString() });
          else next.delete(event.identity);
          return next;
        });
        if (event.raised && status.canManage && event.name) notify(`رفع ${event.name} يده`);
        if (!event.raised && event.identity === localParticipant.identity && event.name == null) notify("خفض المضيف يدك");
        break;
      case "notice":
        notify(event.text);
        if (status.canManage && api.kind === "MEETING") void api.status().then(onStatus).catch(() => undefined);
        break;
      case "poll": {
        const known = pollsRef.current.some((p) => p.id === event.poll.id);
        onPoll(event.poll);
        if (!known && event.poll.status === "OPEN" && !status.canManage) {
          notify(`تصويت جديد: ${event.poll.question} — صوّت من المحادثة`);
          if (panelRef.current !== "chat") setUnread((n) => n + 1);
        }
        break;
      }
      case "grant":
        if (event.identity === localParticipant.identity) {
          const before = myGrant.current;
          myGrant.current = { speak: event.speak, share: event.share };
          if (event.share && !before.share) notify("سمح لك المضيف بمشاركة الشاشة. زر المشاركة في شريط الأدوات.");
          else if (event.speak && !before.speak) notify("سمح لك المضيف بالتحدث. شغّل الميكروفون أو الكاميرا من شريط الأدوات.");
          else if (!event.share && before.share && event.speak) notify("أوقف المضيف مشاركة الشاشة لك.", "warn");
          else if (!event.speak && !event.share) notify("أعادك المضيف مستمعاً. توقف الميكروفون والكاميرا والمشاركة.", "warn");
        }
        break;
    }
  });

  // Room-level events: joins/leaves, reconnects, remote mute, device loss, share end.
  useEffect(() => {
    const person = (p: Participant): ToastPerson => ({ name: p.name || "مشارك", avatar: avatarOf(p), key: p.identity });
    const onJoin = (p: Participant) => {
      if (status.canManage || api.kind === "MEETING") notify(`انضم ${p.name || "مشارك"}`, "info", person(p));
    };
    const onLeft = (p: Participant) => {
      if (status.canManage || api.kind === "MEETING") notify(`غادر ${p.name || "مشارك"}`, "info", person(p));
    };
    const onReconnecting = () => {
      connection.reconnecting();
      onConnectionEvent({ event: "reconnecting" });
    };
    const onReconnected = () => {
      const back = connection.back();
      onConnectionEvent({ event: "reconnected", ...(back ?? {}) });
    };
    const onMuted = (publication: TrackPublication, participant: Participant) => {
      if (participant.isLocal && publication.source === Track.Source.Microphone && !selfMute.current)
        notify("كتم المضيف الميكروفون. يمكنك تشغيله مجدداً بنفسك متى شئت.", "warn");
      selfMute.current = false;
    };
    const onUnpublished = (publication: LocalTrackPublication) => {
      if (publication.source === Track.Source.ScreenShare) notify("توقفت مشاركة الشاشة.");
    };
    const onRemoteUnpublished = (publication: TrackPublication, participant: Participant) => {
      if (publication.source === Track.Source.ScreenShare) notify(`أنهى ${participant.name || "المقدّم"} مشاركة الشاشة.`);
    };
    const onDevicesChanged = async () => {
      for (const kind of ["audioinput", "videoinput"] as MediaDeviceKind[]) {
        const active = room.getActiveDevice(kind);
        if (!active || active === "default") continue;
        const list = await Room.getLocalDevices(kind, false).catch(() => []);
        if (!list.some((d) => d.deviceId === active)) {
          await room.switchActiveDevice(kind, "default").catch(() => undefined);
          notify(kind === "audioinput" ? "انفصل الميكروفون المختار؛ تحوّلنا إلى الجهاز الافتراضي." : "انفصلت الكاميرا المختارة؛ تحوّلنا إلى الجهاز الافتراضي.", "warn");
        }
      }
    };
    const onDeviceError = (error: Error) => {
      const failure = MediaDeviceFailure.getFailure(error);
      notify(
        failure === MediaDeviceFailure.PermissionDenied
          ? "رُفض إذن الجهاز. اسمح بالميكروفون/الكاميرا من إعدادات الموقع ثم أعد المحاولة."
          : failure === MediaDeviceFailure.DeviceInUse
            ? "الجهاز مستخدم في برنامج آخر. أغلقه ثم أعد المحاولة."
            : failure === MediaDeviceFailure.NotFound
              ? "لم نعثر على الجهاز. وصّله أو اختر غيره من «الأجهزة»."
              : "تعذّر تشغيل الجهاز.",
        "warn",
      );
    };
    room
      .on(RoomEvent.ParticipantConnected, onJoin)
      .on(RoomEvent.ParticipantDisconnected, onLeft)
      .on(RoomEvent.Reconnecting, onReconnecting)
      .on(RoomEvent.Reconnected, onReconnected)
      .on(RoomEvent.TrackMuted, onMuted)
      .on(RoomEvent.LocalTrackUnpublished, onUnpublished)
      .on(RoomEvent.TrackUnpublished, onRemoteUnpublished)
      .on(RoomEvent.MediaDevicesChanged, onDevicesChanged)
      .on(RoomEvent.MediaDevicesError, onDeviceError);
    return () => {
      room
        .off(RoomEvent.ParticipantConnected, onJoin)
        .off(RoomEvent.ParticipantDisconnected, onLeft)
        .off(RoomEvent.Reconnecting, onReconnecting)
        .off(RoomEvent.Reconnected, onReconnected)
        .off(RoomEvent.TrackMuted, onMuted)
        .off(RoomEvent.LocalTrackUnpublished, onUnpublished)
        .off(RoomEvent.TrackUnpublished, onRemoteUnpublished)
        .off(RoomEvent.MediaDevicesChanged, onDevicesChanged)
        .off(RoomEvent.MediaDevicesError, onDeviceError);
    };
  }, [room, notify, status.canManage, api.kind, connection, onConnectionEvent]);

  // Native fullscreen state follows the browser (Escape exits natively).
  useEffect(() => {
    const sync = () => setFullscreen(nativeFullscreenElement() === shell.current);
    for (const name of FULLSCREEN_CHANGE_EVENTS) document.addEventListener(name, sync);
    return () => {
      for (const name of FULLSCREEN_CHANGE_EVENTS) document.removeEventListener(name, sync);
    };
  }, []);

  // Keyboard: Ctrl/⌘+D microphone, Ctrl/⌘+E camera (by physical key, so an Arabic
  // layout works), hold Space to talk while muted, Escape closes. Plain keys never
  // fire while typing or while a control has keyboard focus.
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    const release = () => {
      if (!pushToTalk.current) return;
      pushToTalk.current = false;
      setTalking(false);
      selfMute.current = true;
      void room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (canPublishNow && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        if (event.code === "KeyD" || event.code === "KeyE") {
          event.preventDefault();
          if (!event.repeat) void toggleRef.current(event.code === "KeyD" ? "mic" : "cam");
          return;
        }
      }
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if (typing) return;
      if (event.key === "Escape") {
        if (menu) setMenu(null);
        else if (focus && !fullscreen) setFocus(false);
        return;
      }
      if (event.code === "Space" && canPublishNow && !isInteractive(target)) {
        event.preventDefault();
        if (event.repeat || pushToTalk.current || micOnRef.current) return;
        pushToTalk.current = true;
        setTalking(true);
        void enableMicrophone(room, prefsRef.current.audioProfile).catch((error) => {
          pushToTalk.current = false;
          setTalking(false);
          notify(deviceFailureMessage(error, "audio"), "warn");
        });
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") release();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
  }, [menu, focus, fullscreen, room, canPublishNow, notify]);

  const cameras = useMemo(
    () =>
      tracks.filter(
        (ref) =>
          ref.source === Track.Source.Camera &&
          // Subscribe-only viewers (students) never get placeholder tiles.
          (ref.participant.isLocal ? canPublishNow : ref.participant.permissions?.canPublish === true || !!ref.publication),
      ),
    [tracks, canPublishNow],
  );
  const screens = useMemo(() => tracks.filter((ref) => ref.source === Track.Source.ScreenShare && ref.publication), [tracks]);

  const remotePublishing = participants.some((p) => !p.isLocal && p.trackPublications.size > 0);
  const mediaArriving = participants.some(
    (p) =>
      !p.isLocal &&
      [...p.trackPublications.values()].some((pub) => {
        const remote = pub as RemoteTrackPublication;
        return remote.isSubscribed && remote.track && !remote.isMuted && remote.track.streamState !== Track.StreamState.Paused;
      }),
  );
  const view = connectionView({ state, quality, expectingMedia: !canPublishNow && remotePublishing, mediaArriving });
  const raised = hands.has(localParticipant.identity);
  const support = mediaSupport();
  // The server lists sources explicitly, so "may share" is simply whether it is listed.
  const mayShare = livePermissions
    ? liveSources.length === 0 || liveSources.includes(SOURCE_SCREEN_SHARE)
    : !!status.myGrant?.share ||
      (status.myRole !== "guest" && status.myRole !== "student" && (status.kind === "CLASSROOM" || status.myRole !== "participant" || !!status.participantsCanShare));
  const canShare = canPublishNow && support.screenShare && mayShare;
  const host = participants.find((p) => p.attributes?.role === "host");

  async function toggle(kind: "mic" | "cam" | "screen") {
    try {
      if (kind === "mic") {
        pushToTalk.current = false;
        setTalking(false);
        selfMute.current = isMicrophoneEnabled;
        if (isMicrophoneEnabled) await localParticipant.setMicrophoneEnabled(false);
        else await enableMicrophone(room, prefs.audioProfile);
      } else if (kind === "cam") {
        if (isCameraEnabled) await localParticipant.setCameraEnabled(false);
        else await enableCamera(room, prefs.cameraQuality);
      } else if (isScreenShareEnabled) await localParticipant.setScreenShareEnabled(false);
      else {
        setMenu(null);
        await startScreenShare(localParticipant, prefs.shareMode, shareAudio);
      }
    } catch (error) {
      if ((error as Error)?.name === "NotAllowedError" && kind === "screen") notify("أُلغيت مشاركة الشاشة أو رُفض الإذن.", "warn");
      else notify(deviceFailureMessage(error, kind === "cam" ? "video" : "audio"), "warn");
    }
  }

  async function toggleFullscreen() {
    if (fullscreen) {
      exitNativeFullscreen();
      return;
    }
    const element = shell.current;
    if (!element) return;
    // Must run synchronously inside the click for the user-gesture requirement.
    const entered = await enterNativeFullscreen(element);
    if (!entered) {
      setFocus(true);
      notify("ملء الشاشة غير مدعوم في هذا المتصفح؛ فعّلنا وضع التركيز بدلاً منه.");
    }
  }

  const immersive = focus || fullscreen;
  const pendingLobby = status.seats?.filter((s) => s.status === "PENDING").length ?? 0;
  const waitingLabel = host
    ? `${host.name || "المضيف"} متصل — بانتظار أن يبدأ البث بالكاميرا أو مشاركة الشاشة…`
    : status.kind === "MEETING"
      ? "بانتظار انضمام المشاركين…"
      : `بانتظار بث ${status.hostName ?? "المرشد"}…`;

  return (
    <div ref={shell} className={`room-shell ${immersive ? "room-shell--immersive" : ""} ${panel ? "room-shell--panel" : ""}`}>
      {!immersive ? (
        <header className="room-top">
          <div className="room-top__title">
            <span className="room-live" aria-hidden />
            <div>
              <p className="room-eyebrow">{status.kind === "MEETING" ? "اجتماع" : status.bootcampTitle ?? "فصل مباشر"}</p>
              <h1>{status.title}</h1>
            </div>
          </div>
          <div className="room-top__meta">
            <span className={`room-conn room-conn--${view.tone}`} role="status" aria-live="polite">
              <span className="room-conn__dot" aria-hidden /> {view.label}
            </span>
            <span className="room-pill"><Users size={14} aria-hidden /> {participants.length}</span>
            <button type="button" className="room-btn room-btn--ghost room-btn--sm" onClick={onLeave}>
              <LogOut size={16} aria-hidden /> {backLabel}
            </button>
          </div>
        </header>
      ) : (
        <span className={`room-conn room-conn--${view.tone} room-conn--float`} role="status" aria-live="polite">
          <span className="room-conn__dot" aria-hidden /> {view.label}
        </span>
      )}

      {!canPlayAudio ? (
        <button type="button" {...startAudioProps} className="room-audio-gate">
          <Volume2 size={18} aria-hidden /> اضغط لتشغيل صوت الغرفة
        </button>
      ) : null}

      <div className="room-body">
        <main className="room-main" aria-label="منصة البث">
          <RoomStage cameras={cameras} screens={screens} speakers={speakers} mode={mode} hands={new Set(hands.keys())} waitingLabel={waitingLabel} audioOnly={prefs.receiveMode === "audio"} />
          {talking ? (
            <p className="room-ptt" role="status">
              <Mic size={16} aria-hidden /> تتحدث الآن — اترك المسافة للكتم
            </p>
          ) : null}
        </main>
        {panel && !immersive ? (
          <aside className="room-panel" aria-label={panel === "people" ? "المشاركون" : "المحادثة"}>
            <div className="room-panel__tabs" role="tablist">
              <button type="button" role="tab" aria-selected={panel === "people"} onClick={() => setPanel("people")}>
                المشاركون ({participants.length}){pendingLobby ? ` · ${pendingLobby} بالانتظار` : ""}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panel === "chat"}
                onClick={() => {
                  setPanel("chat");
                  setUnread(0);
                }}
              >
                المحادثة{unread ? ` (${unread})` : ""}
              </button>
              <button type="button" className="room-chip" onClick={() => setPanel(null)} aria-label="إغلاق اللوحة"><X size={14} aria-hidden /></button>
            </div>
            {panel === "people" ? (
              <ParticipantsPanel api={api} status={status} hands={hands} notify={notify} onStatus={onStatus} roomPath={roomPath} />
            ) : (
              <ChatPanel api={api} status={status} messages={messages} chatEnabled={chatEnabled} notify={notify} onChatEnabled={setChatEnabled} myIdentity={status.myIdentity} polls={polls} onPoll={onPoll} />
            )}
          </aside>
        ) : null}
      </div>

      <nav className="room-toolbar" aria-label="أدوات الغرفة">
        <div className="room-toolbar__group">
          {canPublishNow ? (
            <>
              <ToolButton label={isMicrophoneEnabled ? "كتم الميكروفون" : "تشغيل الميكروفون"} off={!isMicrophoneEnabled} pressed={isMicrophoneEnabled} onClick={() => void toggle("mic")}>
                {isMicrophoneEnabled ? <Mic size={20} aria-hidden /> : <MicOff size={20} aria-hidden />}
              </ToolButton>
              <ToolButton label={isCameraEnabled ? "إيقاف الكاميرا" : "تشغيل الكاميرا"} off={!isCameraEnabled} pressed={isCameraEnabled} onClick={() => void toggle("cam")}>
                {isCameraEnabled ? <Video size={20} aria-hidden /> : <VideoOff size={20} aria-hidden />}
              </ToolButton>
            </>
          ) : null}
          {canShare ? (
            <span className="room-toolbar__split">
              <ToolButton label={isScreenShareEnabled ? "إيقاف المشاركة" : "مشاركة الشاشة"} active={isScreenShareEnabled} pressed={isScreenShareEnabled} onClick={() => void toggle("screen")}>
                {isScreenShareEnabled ? <MonitorOff size={20} aria-hidden /> : <Monitor size={20} aria-hidden />}
              </ToolButton>
              {!isScreenShareEnabled ? (
                <button type="button" className="room-tool room-tool--caret" aria-label="خيارات المشاركة" aria-expanded={menu === "share"} onClick={() => setMenu(menu === "share" ? null : "share")}>
                  <ChevronUp size={16} aria-hidden />
                </button>
              ) : null}
              {menu === "share" ? (
                <div className="room-popover room-popover--up room-popover--wide" role="dialog" aria-label="خيارات مشاركة الشاشة">
                  <Choice name="نوع المحتوى المشترك" value={prefs.shareMode} options={SHARE_MODES} onChange={(shareMode) => updatePrefs({ shareMode })} />
                  <label className="room-check">
                    <input type="checkbox" checked={shareAudio} onChange={(e) => setShareAudio(e.target.checked)} />
                    مشاركة صوت التبويب/النظام بجودة ستيريو (Chrome وEdge فقط)
                  </label>
                  <p className="room-hint">لتجنّب الصدى شارك تبويباً أو نافذة لا تشغّل صوت هذه الغرفة.</p>
                </div>
              ) : null}
            </span>
          ) : null}
          {!status.canManage ? (
            <ToolButton label={raised ? "خفض اليد" : "رفع اليد"} active={raised} pressed={raised} onClick={() => void api.hand(!raised).catch((e) => notify(backendErrorMessage(e, "تعذّر رفع اليد"), "warn"))}>
              <Hand size={20} aria-hidden />
            </ToolButton>
          ) : null}
        </div>

        <div className="room-toolbar__group">
          <ToolButton label="المحادثة" active={panel === "chat"} badge={unread || undefined} onClick={() => { setFocus(false); setPanel(panel === "chat" ? null : "chat"); setUnread(0); }}>
            <MessageSquare size={20} aria-hidden />
          </ToolButton>
          <ToolButton label="المشاركون" active={panel === "people"} badge={(pendingLobby || hands.size) || undefined} onClick={() => { setFocus(false); setPanel(panel === "people" ? null : "people"); }}>
            <Users size={20} aria-hidden />
          </ToolButton>
          <span className="room-toolbar__split">
            <ToolButton label="التخطيط" active={menu === "layout"} onClick={() => setMenu(menu === "layout" ? null : "layout")}>
              <LayoutGrid size={20} aria-hidden />
            </ToolButton>
            {menu === "layout" ? (
              <div className="room-popover room-popover--up" role="menu" aria-label="تخطيط العرض">
                {([
                  ["auto", "تلقائي (الشاشة المشتركة أولاً)"],
                  ["speaker", "المتحدث"],
                  ["gallery", "معرض المشاركين"],
                ] as const).map(([value, label]) => (
                  <button key={value} type="button" role="menuitemradio" aria-checked={mode === value} className="room-menu-item" onClick={() => { setMode(value); setMenu(null); }}>
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </span>
          <ToolButton label={focus ? "الخروج من وضع التركيز" : "وضع التركيز"} active={focus} pressed={focus} onClick={() => setFocus((v) => !v)}>
            <Focus size={20} aria-hidden />
          </ToolButton>
          <ToolButton label={fullscreen ? "الخروج من ملء الشاشة" : "ملء الشاشة"} active={fullscreen} pressed={fullscreen} onClick={() => void toggleFullscreen()}>
            {fullscreen ? <Minimize size={20} aria-hidden /> : <Expand size={20} aria-hidden />}
          </ToolButton>
          <span className="room-toolbar__split">
            <ToolButton label="الإعدادات" active={menu === "settings"} onClick={() => setMenu(menu === "settings" ? null : "settings")}>
              <Settings2 size={20} aria-hidden />
            </ToolButton>
            {menu === "settings" ? (
              <div className="room-popover--anchor">
                <RoomSettings
                  canPublish={canPublishNow}
                  prefs={prefs}
                  busy={switching}
                  onAudioProfile={(profile) => void switchAudioProfile(profile)}
                  onCameraQuality={(quality) => void switchCameraQuality(quality)}
                  onReceiveMode={(receiveMode) => updatePrefs({ receiveMode })}
                  onDevice={updatePrefs}
                  onClose={() => setMenu(null)}
                />
              </div>
            ) : null}
          </span>
        </div>

        <div className="room-toolbar__group">
          <span className="room-toolbar__split">
            <ToolButton label="مغادرة" danger onClick={() => (status.canManage ? setMenu(menu === "leave" ? null : "leave") : onLeave())}>
              <PhoneOff size={20} aria-hidden />
            </ToolButton>
            {menu === "leave" ? (
              <div className="room-popover room-popover--up room-popover--end" role="menu" aria-label="المغادرة أو الإنهاء">
                <button type="button" role="menuitem" className="room-menu-item" onClick={() => { setMenu(null); onLeave(); }}>
                  <LogOut size={16} aria-hidden /> مغادرة فقط (تبقى الغرفة مفتوحة)
                </button>
                <button type="button" role="menuitem" className="room-menu-item room-menu-item--danger" onClick={() => { setMenu(null); onEndForAll(); }}>
                  <PhoneOff size={16} aria-hidden /> إنهاء {status.kind === "MEETING" ? "الاجتماع" : "الفصل"} للجميع…
                </button>
              </div>
            ) : null}
          </span>
        </div>
      </nav>

      <RoomAudioRenderer />

      {showReady ? (
        <div className="room-ready">
          <RoomInvite status={status} onClose={dismissReady} />
        </div>
      ) : null}

      <div className="room-toasts" aria-live="polite">
        {toasts.map((toast) => (
          <p key={toast.id} className={`room-toast room-toast--${toast.tone} ${toast.person ? "room-toast--person" : ""}`} onClick={() => dismiss(toast.id)}>
            {toast.person ? <ParticipantAvatar name={toast.person.name} src={toast.person.avatar} colorKey={toast.person.key} size={28} /> : null}
            <span>{toast.text}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
