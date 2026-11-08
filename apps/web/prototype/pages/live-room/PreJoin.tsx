// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import {
  createLocalAudioTrack,
  createLocalVideoTrack,
  MediaDeviceFailure,
  Room,
  type LocalAudioTrack,
  type LocalVideoTrack,
} from "livekit-client";
import { useTrackVolume } from "@livekit/components-react";
import { Mic, MicOff, Video, VideoOff, Volume2, LogIn, ShieldCheck, Headphones } from "lucide-react";
import { AUDIO_PROFILES, CAMERA_QUALITIES, mediaSupport, type AudioProfile, type CameraQuality } from "./roomMedia";
import { ROLE_LABELS, type RoomStatus } from "../../lib/liveClassroom";
import { dashboardPathForRole, readEtraRole } from "../../lib/cartStorage";
import { ParticipantAvatar } from "./ParticipantAvatar";

/** Where this account can add a photo, or null (staff accounts have no profile page). */
function profilePath() {
  const role = readEtraRole();
  return role === "student" || role === "mentor" || role === "ambassador" ? `${dashboardPathForRole(role)}/profile` : null;
}

export type JoinChoices = {
  audioEnabled: boolean;
  videoEnabled: boolean;
  audioDeviceId?: string;
  videoDeviceId?: string;
  outputDeviceId?: string;
  audioProfile: AudioProfile;
  cameraQuality: CameraQuality;
};

/** Precise, actionable Arabic explanation for a capture failure. */
export function deviceFailureMessage(error: unknown, kind: "audio" | "video") {
  const device = kind === "audio" ? "الميكروفون" : "الكاميرا";
  switch (MediaDeviceFailure.getFailure(error)) {
    case MediaDeviceFailure.PermissionDenied:
      return `رُفض إذن ${device}. افتح إعدادات الموقع من شريط العنوان واسمح بـ${device} ثم أعد المحاولة.`;
    case MediaDeviceFailure.NotFound:
      return `لم نعثر على ${device}. وصّل الجهاز أو اختر جهازاً آخر.`;
    case MediaDeviceFailure.DeviceInUse:
      return `${device} مستخدم في برنامج آخر (Zoom أو Teams مثلاً). أغلقه ثم أعد المحاولة.`;
    default:
      return `تعذّر تشغيل ${device}. يمكنك الدخول بدونه وتجربته من داخل الغرفة.`;
  }
}

export function MicMeter({ track }: { track: LocalAudioTrack | null }) {
  const volume = useTrackVolume(track ?? undefined);
  const level = Math.min(1, volume * 4);
  const bars = 12;
  return (
    <div className="room-meter" role="meter" aria-label="مستوى الميكروفون" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className={i / bars < level ? "room-meter__bar room-meter__bar--on" : "room-meter__bar"} />
      ))}
    </div>
  );
}

function DeviceSelect({
  kind,
  label,
  value,
  onChange,
  refreshKey,
}: {
  kind: MediaDeviceKind;
  label: string;
  value?: string;
  onChange: (id: string) => void;
  refreshKey: number;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let active = true;
    Room.getLocalDevices(kind, false)
      .then((list) => active && setDevices(list.filter((d) => d.deviceId)))
      .catch(() => active && setDevices([]));
    const onChangeDevices = () =>
      void Room.getLocalDevices(kind, false).then((list) => active && setDevices(list.filter((d) => d.deviceId)));
    navigator.mediaDevices?.addEventListener?.("devicechange", onChangeDevices);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", onChangeDevices);
    };
  }, [kind, refreshKey]);
  if (!devices.length) return null;
  return (
    <label className="room-field">
      <span>{label}</span>
      <select value={value ?? devices[0]?.deviceId} onChange={(e) => onChange(e.target.value)}>
        {devices.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || `${label} ${i + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Plays a short tone through the selected output device where the browser allows it. */
async function playTestTone(outputDeviceId?: string) {
  const context = new AudioContext();
  await context.resume();
  const destination = context.createMediaStreamDestination();
  const tone = context.createOscillator();
  const gain = context.createGain();
  tone.frequency.value = 660;
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.6);
  tone.connect(gain).connect(destination);
  const audio = new Audio();
  audio.srcObject = destination.stream;
  const sink = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
  if (outputDeviceId && sink.setSinkId) await sink.setSinkId(outputDeviceId);
  await audio.play();
  tone.start();
  tone.stop(context.currentTime + 0.65);
  tone.onended = () => {
    audio.pause();
    audio.srcObject = null;
    void context.close();
  };
}

export function PreJoin({
  status,
  busy,
  onJoin,
  initial,
}: {
  status: RoomStatus;
  busy: boolean;
  onJoin: (choices: JoinChoices) => void;
  initial: JoinChoices;
}) {
  const support = mediaSupport();
  const publisher = status.canPublish && support.capture;
  const [choices, setChoices] = useState<JoinChoices>({ ...initial, audioEnabled: publisher, videoEnabled: false });
  const [audioTrack, setAudioTrack] = useState<LocalAudioTrack | null>(null);
  const [videoTrack, setVideoTrack] = useState<LocalVideoTrack | null>(null);
  const [audioError, setAudioError] = useState("");
  const [videoError, setVideoError] = useState("");
  const [toneNote, setToneNote] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Preview microphone: one track at a time, always stopped on change/unmount.
  useEffect(() => {
    if (!publisher || !choices.audioEnabled) return;
    let track: LocalAudioTrack | null = null;
    let cancelled = false;
    setAudioError("");
    // Preview with the chosen profile so the meter reflects what others will hear.
    createLocalAudioTrack({ ...AUDIO_PROFILES[choices.audioProfile].capture, deviceId: choices.audioDeviceId })
      .then((created) => {
        if (cancelled) return created.stop();
        track = created;
        setAudioTrack(created);
        setRefreshKey((k) => k + 1); // labels become available after permission
      })
      .catch((error) => {
        if (!cancelled) {
          setAudioError(deviceFailureMessage(error, "audio"));
          setChoices((c) => ({ ...c, audioEnabled: false }));
        }
      });
    return () => {
      cancelled = true;
      track?.stop();
      setAudioTrack(null);
    };
  }, [publisher, choices.audioEnabled, choices.audioDeviceId, choices.audioProfile]);

  useEffect(() => {
    if (!publisher || !choices.videoEnabled) return;
    let track: LocalVideoTrack | null = null;
    let cancelled = false;
    setVideoError("");
    createLocalVideoTrack({ ...CAMERA_QUALITIES[choices.cameraQuality].capture, deviceId: choices.videoDeviceId })
      .then((created) => {
        if (cancelled) return created.stop();
        track = created;
        setVideoTrack(created);
        setRefreshKey((k) => k + 1);
      })
      .catch((error) => {
        if (!cancelled) {
          setVideoError(deviceFailureMessage(error, "video"));
          setChoices((c) => ({ ...c, videoEnabled: false }));
        }
      });
    return () => {
      cancelled = true;
      track?.stop();
      setVideoTrack(null);
    };
  }, [publisher, choices.videoEnabled, choices.videoDeviceId, choices.cameraQuality]);

  useEffect(() => {
    const element = videoRef.current;
    if (!element || !videoTrack) return;
    videoTrack.attach(element);
    return () => {
      videoTrack.detach(element);
    };
  }, [videoTrack]);

  const role = status.myRole ? ROLE_LABELS[status.myRole] : undefined;

  return (
    <section className="room-prejoin" aria-labelledby="prejoin-title">
      <div className="room-prejoin__preview">
        {publisher ? (
          <div className="room-prejoin__video">
            {videoTrack ? (
              <video ref={videoRef} className="room-mirror" muted playsInline aria-label="معاينة الكاميرا" />
            ) : (
              <div className="room-prejoin__placeholder">
                {status.me ? (
                  <ParticipantAvatar name={status.me.name} src={status.me.avatarUrl} colorKey={status.myIdentity} size={112} />
                ) : (
                  <VideoOff size={36} aria-hidden />
                )}
                <span>{status.me ? "هكذا سيراك الآخرون والكاميرا متوقفة" : "الكاميرا متوقفة"}</span>
              </div>
            )}
            <div className="room-prejoin__toggles">
              <button
                type="button"
                className={`room-btn room-btn--round ${choices.audioEnabled ? "" : "room-btn--off"}`}
                aria-pressed={choices.audioEnabled}
                aria-label={choices.audioEnabled ? "إيقاف الميكروفون" : "تشغيل الميكروفون"}
                onClick={() => setChoices((c) => ({ ...c, audioEnabled: !c.audioEnabled }))}
              >
                {choices.audioEnabled ? <Mic size={20} aria-hidden /> : <MicOff size={20} aria-hidden />}
              </button>
              <button
                type="button"
                className={`room-btn room-btn--round ${choices.videoEnabled ? "" : "room-btn--off"}`}
                aria-pressed={choices.videoEnabled}
                aria-label={choices.videoEnabled ? "إيقاف الكاميرا" : "تشغيل الكاميرا"}
                onClick={() => setChoices((c) => ({ ...c, videoEnabled: !c.videoEnabled }))}
              >
                {choices.videoEnabled ? <Video size={20} aria-hidden /> : <VideoOff size={20} aria-hidden />}
              </button>
            </div>
          </div>
        ) : (
          <div className="room-prejoin__viewer">
            <Headphones size={40} aria-hidden />
            <p>ستشاهد البث وتسمعه. لا يُطلب منك ميكروفون أو كاميرا.</p>
          </div>
        )}
      </div>

      <div className="room-prejoin__panel">
        <p className="room-eyebrow">{status.kind === "MEETING" ? "اجتماع إترا" : "فصل إترا المباشر"}</p>
        <h2 id="prejoin-title">جاهز للدخول؟</h2>
        <p className="room-muted">
          {status.title}
          {role ? ` · تدخل بصفة ${role}` : ""}
        </p>
        {status.me ? (
          <div className="room-identity" aria-label="هويتك في الغرفة">
            <ParticipantAvatar name={status.me.name} src={status.me.avatarUrl} colorKey={status.myIdentity} size={44} />
            <span className="room-identity__text">
              <span className="room-muted">ستدخل باسم</span>
              <strong>{status.me.name}</strong>
            </span>
            {!status.me.avatarUrl && !status.myIdentity?.startsWith("guest") && profilePath() ? (
              <a className="room-identity__hint" href={profilePath()!} target="_blank" rel="noopener">أضف صورة لحسابك</a>
            ) : null}
          </div>
        ) : null}
        {status.myRole === "moderator" ? (
          <p className="room-callout" role="note">
            <ShieldCheck size={16} aria-hidden /> دخولك ظاهر لجميع المشاركين باسمك وصفة «إدارة إترا»، ويُسجَّل في سجل الغرفة.
          </p>
        ) : null}

        {publisher ? (
          <>
            <DeviceSelect
              kind="audioinput"
              label="الميكروفون"
              value={choices.audioDeviceId}
              onChange={(id) => setChoices((c) => ({ ...c, audioDeviceId: id }))}
              refreshKey={refreshKey}
            />
            {choices.audioEnabled ? <MicMeter track={audioTrack} /> : null}
            {audioError ? <p className="room-error" role="alert">{audioError}</p> : null}
            <label className="room-field">
              <span>جودة الصوت</span>
              <select value={choices.audioProfile} onChange={(e) => setChoices((c) => ({ ...c, audioProfile: e.target.value as AudioProfile }))}>
                {(Object.keys(AUDIO_PROFILES) as AudioProfile[]).map((key) => (
                  <option key={key} value={key}>{AUDIO_PROFILES[key].label}</option>
                ))}
              </select>
            </label>
            <p className="room-hint">{AUDIO_PROFILES[choices.audioProfile].hint}</p>
            <DeviceSelect
              kind="videoinput"
              label="الكاميرا"
              value={choices.videoDeviceId}
              onChange={(id) => setChoices((c) => ({ ...c, videoDeviceId: id }))}
              refreshKey={refreshKey}
            />
            {videoError ? <p className="room-error" role="alert">{videoError}</p> : null}
            <label className="room-field">
              <span>دقة الكاميرا</span>
              <select value={choices.cameraQuality} onChange={(e) => setChoices((c) => ({ ...c, cameraQuality: e.target.value as CameraQuality }))}>
                {(Object.keys(CAMERA_QUALITIES) as CameraQuality[]).map((key) => (
                  <option key={key} value={key}>{CAMERA_QUALITIES[key].label}</option>
                ))}
              </select>
            </label>
            <p className="room-hint">{CAMERA_QUALITIES[choices.cameraQuality].hint}</p>
          </>
        ) : null}

        {support.outputSelection ? (
          <DeviceSelect
            kind="audiooutput"
            label="السماعة"
            value={choices.outputDeviceId}
            onChange={(id) => setChoices((c) => ({ ...c, outputDeviceId: id }))}
            refreshKey={refreshKey}
          />
        ) : null}
        <button
          type="button"
          className="room-btn room-btn--ghost"
          onClick={() =>
            void playTestTone(choices.outputDeviceId)
              .then(() => setToneNote("إن سمعت النغمة فالسماعة تعمل."))
              .catch(() => setToneNote("تعذّر تشغيل النغمة. تحقق من السماعة ومستوى الصوت."))
          }
        >
          <Volume2 size={18} aria-hidden /> اختبار السماعة
        </button>
        {toneNote ? <p className="room-hint" role="status">{toneNote}</p> : null}

        <button
          type="button"
          className="room-btn room-btn--primary room-btn--wide"
          disabled={busy}
          onClick={() => {
            audioTrack?.stop();
            videoTrack?.stop();
            onJoin({ ...choices, audioEnabled: publisher && choices.audioEnabled, videoEnabled: publisher && choices.videoEnabled });
          }}
        >
          <LogIn size={18} aria-hidden /> {busy ? "جارٍ الدخول…" : status.kind === "MEETING" ? "دخول الاجتماع" : "دخول الفصل"}
        </button>
      </div>
    </section>
  );
}
