// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LiveKitRoom } from "@livekit/components-react";
import { DisconnectReason, LogLevel, setLogLevel } from "livekit-client";
import { ArrowRight, CalendarClock, CircleSlash, Clock3, Hourglass, RefreshCw, ShieldAlert, WifiOff } from "lucide-react";
import { BackendError, backendErrorMessage } from "../../lib/backendClient";
import type { RoomCredentials, RoomStatus } from "../../lib/liveClassroom";
import { classroomFailure } from "../live-classroom/classroomFailure";
import type { RoomApi } from "./roomApi";
import { PreJoin, type JoinChoices } from "./PreJoin";
import { RoomExperience } from "./RoomExperience";
import { ConnectionTracker, RejoinBudget, loadPrefs, mediaSupport, roomOptionsFor, savePrefs, type MediaPrefs } from "./roomMedia";
import "./live-room.css";

// Keep SDK diagnostics (which may include signalling URLs) out of browser logs.
setLogLevel(LogLevel.silent);

type Blocker = { icon: "denied" | "network" | "ended" | "cancelled" | "unsupported" | "waiting" | "lobby"; title: string; body: string; retry?: boolean };

function when(iso?: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("ar-SA", { weekday: "long", hour: "numeric", minute: "2-digit", day: "numeric", month: "long" });
}

const ICONS = {
  denied: ShieldAlert,
  network: WifiOff,
  ended: CircleSlash,
  cancelled: CircleSlash,
  unsupported: ShieldAlert,
  waiting: CalendarClock,
  lobby: Hourglass,
};

function StateScreen({ blocker, onRetry, onBack, backLabel, status }: { blocker: Blocker; onRetry: () => void; onBack: () => void; backLabel: string; status: RoomStatus | null }) {
  const Icon = ICONS[blocker.icon];
  return (
    <section className={`room-state room-state--${blocker.icon}`} role={blocker.icon === "waiting" || blocker.icon === "lobby" ? "status" : "alert"}>
      <span className="room-state__icon" aria-hidden>
        <Icon size={34} />
      </span>
      {status?.title ? <p className="room-eyebrow">{status.title}</p> : null}
      <h2>{blocker.title}</h2>
      <p className="room-muted">{blocker.body}</p>
      {blocker.icon === "waiting" && status?.startAt ? (
        <p className="room-pill"><Clock3 size={14} aria-hidden /> {when(status.startAt)}</p>
      ) : null}
      <div className="room-state__actions">
        {blocker.retry ? (
          <button type="button" className="room-btn room-btn--primary" onClick={onRetry}>
            <RefreshCw size={16} aria-hidden /> إعادة المحاولة
          </button>
        ) : null}
        <button type="button" className="room-btn room-btn--ghost" onClick={onBack}>
          <ArrowRight size={16} aria-hidden /> {backLabel}
        </button>
      </div>
    </section>
  );
}

function blockerFor(status: RoomStatus | null, error: BackendError | null, offline: boolean): Blocker | null {
  if (!mediaSupport().webrtc)
    return { icon: "unsupported", title: "المتصفح لا يدعم البث المباشر", body: "افتح الرابط في نسخة حديثة من Chrome أو Edge أو Safari أو Firefox." };
  if (error) {
    if (error.status === 403)
      return { icon: "denied", title: "لا يمكنك الدخول", body: error.message || "انتهى وصولك أو أوقفه المضيف.", retry: true };
    if (error.status === 404)
      return { icon: "denied", title: "الغرفة غير متاحة", body: "قد تكون غير مسجّل فيها، أو انتهت صلاحية الوصول، أو أن الميزة غير مفعّلة لحسابك." };
    if (error.status === 401) return { icon: "denied", title: "انتهت الجلسة", body: "سجّل الدخول من جديد ثم افتح الرابط." };
    return {
      icon: "network",
      title: offline ? "لا يوجد اتصال بالإنترنت" : "تعذّر التحقق من الغرفة",
      body: offline ? "سنحاول مجدداً تلقائياً فور عودة الشبكة." : error.message || "أعد المحاولة بعد لحظات.",
      retry: true,
    };
  }
  if (!status) return null;
  if (status.state === "CANCELLED") return { icon: "cancelled", title: "أُلغيت هذه الجلسة", body: "لن يُعقد البث. راجع جدولك للمواعيد البديلة." };
  if (status.state === "ENDED")
    return {
      icon: "ended",
      title: status.kind === "MEETING" ? "انتهى الاجتماع" : "انتهى الفصل",
      body: status.endReason === "SCHEDULE" ? "انتهى الوقت المحدد للبث." : "شكراً لحضورك.",
    };
  if (status.myStatus === "PENDING")
    return { icon: "lobby", title: "أنت في غرفة الانتظار", body: "تظهر لك شاشة الدخول هنا فور موافقة المضيف. أبقِ هذه الصفحة مفتوحة." };
  if (status.state === "WAITING")
    return {
      icon: "waiting",
      title: status.kind === "MEETING" ? "لم يبدأ الاجتماع بعد" : "لم يبدأ الفصل بعد",
      body: status.canManage
        ? "ابدأ الغرفة عندما تكون جاهزاً؛ يتاح البدء قبل الموعد بربع ساعة."
        : `ستُفتح الغرفة تلقائياً عندما يبدأها ${status.hostName ?? "المضيف"}.`,
    };
  return null;
}

export function RoomPage({
  api,
  roomPath,
  backPath,
  backLabel,
  onNavigate,
  onConnected,
}: {
  api: RoomApi;
  roomPath: string;
  backPath: string;
  backLabel: string;
  onNavigate: (path: string) => void;
  onConnected?: (status: RoomStatus) => void;
}) {
  const [status, setStatus] = useState<RoomStatus | null>(null);
  const [error, setError] = useState<BackendError | null>(null);
  const [credentials, setCredentials] = useState<RoomCredentials | null>(null);
  // Remembered per browser: profiles and devices (a stale device id is only an "ideal" constraint).
  const [choices, setChoices] = useState<JoinChoices>(() => {
    const prefs = loadPrefs();
    return {
      audioEnabled: false,
      videoEnabled: false,
      audioProfile: prefs.audioProfile,
      cameraQuality: prefs.cameraQuality,
      audioDeviceId: prefs.audioDeviceId,
      videoDeviceId: prefs.videoDeviceId,
      outputDeviceId: prefs.outputDeviceId,
    };
  });
  const updatePrefs = useCallback((patch: Partial<MediaPrefs>) => {
    savePrefs(patch);
    setChoices((current) => ({
      ...current,
      ...(patch.audioProfile ? { audioProfile: patch.audioProfile } : {}),
      ...(patch.cameraQuality ? { cameraQuality: patch.cameraQuality } : {}),
    }));
  }, []);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [offline, setOffline] = useState(typeof navigator !== "undefined" && navigator.onLine === false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [poll, setPoll] = useState(0);
  const credentialsRef = useRef(credentials);
  credentialsRef.current = credentials;
  const wanted = useRef(false); // the user intends to be in the room
  const budget = useMemo(() => new RejoinBudget(3, 120_000), []);
  // Survives every <LiveKitRoom> remount, so a drop ending in a rejoin is measured whole.
  const connection = useMemo(() => new ConnectionTracker(), []);
  const report = useCallback(
    (event: Parameters<RoomApi["connection"]>[0]) => {
      // Diagnostics only: never block or fail the room on it.
      void api.connection({ ...event, online: typeof navigator === "undefined" ? undefined : navigator.onLine }).catch(() => undefined);
    },
    [api],
  );
  const mounted = useRef(true);
  const apiFailures = useRef(0);
  const previous = useRef<RoomStatus | null>(null);
  useEffect(() => () => void (mounted.current = false), []);

  const joining = useRef(false);
  const join = useCallback(
    async (next: JoinChoices = choices, automatic = false) => {
      // Single flight: rotation can be noticed by both the poll and the disconnect
      // handler; a second concurrent request would only hit the 10 s issuance limit.
      if (joining.current) return;
      joining.current = true;
      setBusy(true);
      setNotice(automatic ? "جارٍ إعادة الاتصال بالغرفة…" : "");
      setChoices(next);
      if (!automatic) {
        savePrefs({
          audioProfile: next.audioProfile,
          cameraQuality: next.cameraQuality,
          audioDeviceId: next.audioDeviceId,
          videoDeviceId: next.videoDeviceId,
          outputDeviceId: next.outputDeviceId,
        });
      }
      try {
        const result = await api.token();
        if (!mounted.current) return;
        wanted.current = true;
        setCredentials(result);
        setError(null);
      } catch (failure) {
        if (!mounted.current) return;
        if (failure instanceof BackendError && (failure.status === 503 || failure.status === 429)) {
          // Reconciler warming up / per-user issuance interval: one bounded automatic retry.
          setNotice(failure.status === 429 ? "انتظر لحظات، نعيد المحاولة تلقائياً…" : "جارٍ التحقق من خدمة البث…");
          setTimeout(() => {
            if (mounted.current && budget.take()) void join(next, true);
          }, failure.status === 429 ? 10_500 : 5_000);
        } else {
          setNotice(backendErrorMessage(failure, "تعذّر دخول الغرفة. أعد المحاولة بعد لحظات."));
        }
      } finally {
        joining.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [api, budget, choices],
  );

  // Status polling: fast while waiting (smooth start), slower while connected,
  // slowest in a background tab. Revocation is enforced server-side regardless.
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const delay = () => {
      if (document.visibilityState === "hidden") return 30_000;
      if (credentialsRef.current) return status?.canManage && api.kind === "MEETING" ? 6_000 : 15_000;
      return 5_000;
    };
    async function refresh() {
      try {
        const fresh = await api.status();
        if (!active) return;
        // Clear the "temporarily unverified" banner once a check succeeds again.
        if (apiFailures.current > 0) setNotice("");
        apiFailures.current = 0;
        setError(null);
        setStatus(fresh);
        const current = credentialsRef.current;
        if (current && (fresh.state !== "RUNNING" || (fresh.roomName && fresh.roomName !== current.roomName))) {
          if (fresh.state === "RUNNING") connection.lost("ROOM_CHANGED");
          setCredentials(null);
          if (fresh.state === "RUNNING" && budget.take()) void join(undefined, true);
          else if (fresh.state === "RUNNING") setNotice("تم تحديث الغرفة. ادخل مجدداً للمتابعة.");
        }
        // Lobby admission arrives by polling; entering still needs the user's click
        // (device choice and the browser's audio-autoplay gesture).
        if (previous.current?.myStatus === "PENDING" && fresh.myStatus === "ADMITTED") setNotice("وافق المضيف على دخولك.");
        previous.current = fresh;
      } catch (failure) {
        if (!active) return;
        const backend = failure instanceof BackendError ? failure : new BackendError("تعذّر التحقق من الغرفة", 0);
        if ([401, 403, 404].includes(backend.status)) {
          // Authorization lost: leave the media session immediately.
          setCredentials(null);
          wanted.current = false;
          setError(backend);
        } else if (credentialsRef.current) {
          // Transient API failure (network, 5xx, 429) while connected: never drop the
          // media session for it. Revocation is server-side (the reconciler rotates the
          // room or removes the identity), so leaving here only hurt honest users: a
          // throttled status check once dropped every guest of a meeting at once.
          apiFailures.current += 1;
          setNotice("تعذّر التحقق من الغرفة مؤقتاً — يستمر البث ونعيد المحاولة.");
        } else {
          apiFailures.current += 1;
          setError(backend);
        }
      } finally {
        if (active) timer = setTimeout(() => void refresh(), delay());
      }
    }
    void refresh();
    const wake = () => {
      clearTimeout(timer);
      void refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, poll]);

  useEffect(() => {
    const online = () => {
      setOffline(false);
      setPoll((n) => n + 1);
    };
    const gone = () => setOffline(true);
    window.addEventListener("online", online);
    window.addEventListener("offline", gone);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", gone);
    };
  }, []);

  async function manage(action: "start" | "end" | "record") {
    if (action === "record" && !api.startWithRecording) return;
    setBusy(true);
    try {
      const result = await (action === "start" ? api.start() : action === "record" ? api.startWithRecording!() : api.end());
      if (!mounted.current) return;
      setStatus(result);
      if (action === "end") {
        wanted.current = false;
        setCredentials(null);
      }
    } catch (failure) {
      setNotice(backendErrorMessage(failure, "تعذّر تحديث الغرفة."));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function watchRecording(id: string) {
    if (!api.recordingPart) return;
    setBusy(true);
    setNotice("");
    try {
      const { url } = await api.recordingPart(id);
      if (new URL(url).protocol !== "https:") throw new Error("Invalid recording URL");
      window.location.assign(url);
    } catch (failure) {
      setNotice(backendErrorMessage(failure, "تعذّر فتح التسجيل. حاول مجدداً."));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  function leave() {
    wanted.current = false;
    setCredentials(null);
    onNavigate(backPath);
  }

  const onDisconnected = (reason?: DisconnectReason) => {
    setCredentials(null);
    if (!wanted.current) return;
    if (reason !== DisconnectReason.CLIENT_INITIATED) {
      const name = reason === undefined ? "UNKNOWN_REASON" : DisconnectReason[reason];
      connection.lost(name);
      report({ event: "disconnected", reason: name });
    }
    switch (reason) {
      case DisconnectReason.CLIENT_INITIATED:
        wanted.current = false;
        return;
      case DisconnectReason.PARTICIPANT_REMOVED:
        wanted.current = false;
        setNotice("أخرجك المضيف من الغرفة. يمكنك الدخول مجدداً إن كان وصولك ما زال قائماً.");
        setPoll((n) => n + 1);
        return;
      case DisconnectReason.DUPLICATE_IDENTITY:
        wanted.current = false;
        setNotice("فُتحت الغرفة بحسابك في تبويب أو جهاز آخر، فأُغلقت هنا.");
        return;
      default:
        // Room rotated/ended or network gave up: re-check authorization, then re-admit (bounded).
        setPoll((n) => n + 1);
        setTimeout(() => {
          if (!mounted.current || !wanted.current || credentialsRef.current) return;
          if (budget.take()) void join(undefined, true);
          else setNotice("انقطع الاتصال عدة مرات. تحقق من الشبكة ثم اضغط «دخول».");
        }, reason === DisconnectReason.ROOM_DELETED ? 1_200 : 3_000);
    }
  };

  // Fixed per connection: in-room profile switches republish tracks explicitly, so a
  // settings change must never hand <LiveKitRoom> a new options object.
  const roomOptions = useMemo(
    () => ({ ...roomOptionsFor(choices), ...(choices.outputDeviceId ? { audioOutput: { deviceId: choices.outputDeviceId } } : {}) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [credentials?.roomName],
  );
  const blocker = credentials ? null : blockerFor(status, error, offline);
  const back = () => leave();

  if (credentials && status) {
    return (
      <div className="room-root" dir="rtl">
        <LiveKitRoom
          key={credentials.roomName}
          token={credentials.token}
          serverUrl={credentials.serverUrl}
          connect
          audio={credentials.canPublish && choices.audioEnabled ? { deviceId: choices.audioDeviceId } : false}
          video={credentials.canPublish && choices.videoEnabled ? { deviceId: choices.videoDeviceId } : false}
          options={roomOptions}
          onError={(failure) => setNotice(classroomFailure(failure))}
          onConnected={() => {
            setNotice("");
            const back = connection.back();
            if (back) report({ event: "rejoined", ...back });
            onConnected?.(status);
          }}
          onDisconnected={onDisconnected}
          className="room-lk"
        >
          <RoomExperience
            api={api}
            status={status}
            roomPath={roomPath}
            onStatus={setStatus}
            onLeave={leave}
            onEndForAll={() => setConfirmEnd(true)}
            backLabel={backLabel}
            onPrefs={updatePrefs}
            connection={connection}
            onConnectionEvent={report}
          />
        </LiveKitRoom>
        {notice ? <p className="room-banner" role="status">{notice}</p> : null}
        {confirmEnd ? (
          <div className="room-modal" role="alertdialog" aria-modal="true" aria-labelledby="end-title" aria-describedby="end-body">
            <div className="room-modal__card">
              <h2 id="end-title">إنهاء {status.kind === "MEETING" ? "الاجتماع" : "الفصل"} للجميع؟</h2>
              <p id="end-body" className="room-muted">سيخرج كل المشاركين فوراً ولا يمكن إعادة فتح الغرفة. لمجرد المغادرة اختر «إلغاء» ثم «مغادرة فقط».</p>
              <div className="room-modal__actions">
                <button type="button" className="room-btn room-btn--ghost" autoFocus onClick={() => setConfirmEnd(false)}>إلغاء</button>
                <button type="button" className="room-btn room-btn--danger" disabled={busy} onClick={() => { setConfirmEnd(false); void manage("end"); }}>
                  نعم، إنهاء للجميع
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="room-root room-root--lobby" dir="rtl">
      <header className="room-top room-top--lobby">
        <div className="room-top__title">
          <div>
            <p className="room-eyebrow">{api.kind === "MEETING" ? "اجتماعات إترا" : "فصل إترا المباشر"}</p>
            <h1>{status?.title ?? "جارٍ تحميل الغرفة…"}</h1>
            {status?.hostName ? <p className="room-muted">المضيف: {status.hostName}{status.bootcampTitle ? ` · ${status.bootcampTitle}` : ""}</p> : null}
          </div>
        </div>
        <button type="button" className="room-btn room-btn--ghost room-btn--sm" onClick={back}>
          <ArrowRight size={16} aria-hidden /> {backLabel}
        </button>
      </header>
      <div className="room-lobby-body">
        {notice ? <p className="room-banner room-banner--inline" role="status">{notice}</p> : null}
        {status?.state === "RUNNING" && status.recording?.enabled ? (
          <p className="room-banner room-banner--inline" role="status">هذا الفصل مُعدّ للتسجيل. قد يظهر صوتك وصورتك إذا شاركت، ويُتاح التسجيل عند اكتماله بعد انتهاء الفصل.</p>
        ) : null}
        {!status && !error ? (
          <div className="room-state" role="status"><span className="room-spinner" aria-hidden /> <p>جارٍ تحميل الغرفة…</p></div>
        ) : null}
        {blocker ? (
          <>
            <StateScreen blocker={blocker} status={status} onRetry={() => { setError(null); setPoll((n) => n + 1); }} onBack={back} backLabel={backLabel} />
            {status?.canManage && status.state === "WAITING" && !error ? (
              <div className="room-state__actions">
                <button type="button" className="room-btn room-btn--primary" disabled={busy} onClick={() => void manage("start")}>
                  {api.kind === "MEETING" ? "بدء الاجتماع" : "بدء الفصل"}
                </button>
                {status.recording?.available && api.startWithRecording ? (
                  <button type="button" className="room-btn room-btn--secondary" disabled={busy} onClick={() => void manage("record")}>ابدأ الفصل مع التسجيل</button>
                ) : null}
                {api.kind === "MEETING" ? (
                  <button type="button" className="room-btn room-btn--ghost" disabled={busy} onClick={() => void manage("end")}>إلغاء الاجتماع</button>
                ) : null}
              </div>
            ) : null}
            {status?.state === "ENDED" && status.recording?.enabled ? (
              <section className="room-state__actions" aria-label="تسجيلات الفصل">
                {status.recording.pending ? <p role="status">يُجهَّز التسجيل؛ أعد فتح الصفحة لاحقًا.</p> : null}
                {status.recording.failed ? <p role="alert">تعذّر حفظ أحد أجزاء التسجيل.</p> : null}
                {!status.recording.parts.length && !status.recording.pending && !status.recording.failed ? <p>لا يوجد تسجيل متاح.</p> : null}
                {status.recording.parts.map((part, index) => (
                  <button type="button" key={part} className="room-btn room-btn--primary" disabled={busy} onClick={() => void watchRecording(part)}>
                    {status.recording!.parts.length > 1 ? `شاهد الجزء ${index + 1}` : "شاهد التسجيل"}
                  </button>
                ))}
              </section>
            ) : null}
          </>
        ) : status && status.state === "RUNNING" ? (
          <PreJoin status={status} busy={busy} initial={choices} onJoin={(next) => void join(next)} />
        ) : null}
      </div>
    </div>
  );
}
