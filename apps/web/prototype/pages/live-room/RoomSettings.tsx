// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useEffect, useState } from "react";
import { useLocalParticipant, useRoomContext } from "@livekit/components-react";
import { Room, type LocalAudioTrack } from "livekit-client";
import { X } from "lucide-react";
import { MicMeter } from "./PreJoin";
import { useMediaStats, type OutgoingStat } from "./roomControls";
import {
  AUDIO_PROFILES,
  CAMERA_QUALITIES,
  RECEIVE_MODES,
  limitationLabel,
  mediaSupport,
  type AudioProfile,
  type CameraQuality,
  type MediaPrefs,
  type ReceiveMode,
} from "./roomMedia";

type Tab = "audio" | "video" | "receive" | "stats" | "keys";

function DevicePicker({ kind, label, onPicked }: { kind: MediaDeviceKind; label: string; onPicked: (id: string) => void }) {
  const room = useRoomContext();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let active = true;
    const load = () =>
      void Room.getLocalDevices(kind, false)
        .then((list) => active && setDevices(list.filter((d) => d.deviceId)))
        .catch(() => active && setDevices([]));
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, [kind]);
  if (!devices.length) return null;
  return (
    <label className="room-field">
      <span>{label}</span>
      <select
        defaultValue={room.getActiveDevice(kind)}
        onChange={(e) => {
          const id = e.target.value;
          void room.switchActiveDevice(kind, id).then(() => onPicked(id)).catch(() => undefined);
        }}
      >
        {devices.map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>{d.label || `${label} ${i + 1}`}</option>
        ))}
      </select>
    </label>
  );
}

export function Choice<T extends string>({
  name,
  value,
  options,
  onChange,
  disabled,
}: {
  name: string;
  value: T;
  options: Record<T, { label: string; hint: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="room-choice" disabled={disabled}>
      <legend className="room-sr">{name}</legend>
      {(Object.keys(options) as T[]).map((key) => (
        <label key={key} className={`room-choice__item ${value === key ? "room-choice__item--on" : ""}`}>
          <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
          <span>
            <strong>{options[key].label}</strong>
            <small>{options[key].hint}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function OutgoingRow({ label, stat }: { label: string; stat?: OutgoingStat }) {
  if (!stat) return null;
  return (
    <div className="room-stat">
      <dt>{label}</dt>
      <dd>
        {stat.width}×{stat.height} · {stat.fps} إطار/ث{stat.kbps != null ? ` · ${stat.kbps} kbps` : ""}
        <small className={stat.limitation && stat.limitation !== "none" ? "room-stat__warn" : ""}>{limitationLabel(stat.limitation)}</small>
      </dd>
    </div>
  );
}

function StatsView() {
  const room = useRoomContext();
  const stats = useMediaStats(room, true);
  const empty = !stats.camera && !stats.screen && !stats.microphone && !stats.incoming.length;
  return (
    <div className="room-stats" aria-live="off">
      {empty ? <p className="room-hint">لا يوجد بث صادر أو وارد الآن.</p> : null}
      <dl>
        <OutgoingRow label="كاميرتك" stat={stats.camera} />
        <OutgoingRow label="شاشتك" stat={stats.screen} />
        {stats.microphone ? (
          <div className="room-stat">
            <dt>ميكروفونك</dt>
            <dd>
              {stats.microphone.kbps != null ? `${stats.microphone.kbps} kbps` : "—"}
              {stats.microphone.rttMs != null ? ` · زمن الذهاب والعودة ${stats.microphone.rttMs} ms` : ""}
            </dd>
          </div>
        ) : null}
        {stats.incoming.slice(0, 6).map((s, i) => (
          <div className="room-stat" key={`${s.owner}-${s.source}-${i}`}>
            <dt>{s.source === "screen" ? `شاشة ${s.owner}` : `كاميرا ${s.owner}`}</dt>
            <dd>
              {s.width && s.height ? `${s.width}×${s.height}` : "—"}
              {s.fps != null ? ` · ${s.fps} إطار/ث` : ""}
              {s.kbps != null ? ` · ${s.kbps} kbps` : ""}
              {s.codec ? ` · ${s.codec}` : ""}
              {s.lossPct != null ? <small className={s.lossPct >= 3 ? "room-stat__warn" : ""}>فقد الحزم {s.lossPct}٪</small> : null}
            </dd>
          </div>
        ))}
      </dl>
      <p className="room-hint">تُحدَّث كل ثانيتين وتبقى على جهازك فقط.</p>
    </div>
  );
}

export function RoomSettings({
  canPublish,
  prefs,
  busy,
  onAudioProfile,
  onCameraQuality,
  onReceiveMode,
  onDevice,
  onClose,
}: {
  canPublish: boolean;
  prefs: MediaPrefs;
  busy: boolean;
  onAudioProfile: (profile: AudioProfile) => void;
  onCameraQuality: (quality: CameraQuality) => void;
  onReceiveMode: (mode: ReceiveMode) => void;
  onDevice: (patch: Partial<MediaPrefs>) => void;
  onClose: () => void;
}) {
  const support = mediaSupport();
  const { microphoneTrack } = useLocalParticipant();
  const tabs: [Tab, string][] = [
    ["audio", "الصوت"],
    ...(canPublish ? ([["video", "الكاميرا"]] as [Tab, string][]) : []),
    ["receive", "الاستقبال"],
    ["stats", "الإحصاءات"],
    ["keys", "الاختصارات"],
  ];
  const [tab, setTab] = useState<Tab>(canPublish ? "audio" : "receive");
  const micTrack = microphoneTrack?.track as LocalAudioTrack | undefined;

  return (
    <div className="room-popover room-settings" role="dialog" aria-label="إعدادات البث">
      <div className="room-popover__head">
        <strong>الإعدادات</strong>
        <button type="button" className="room-chip" onClick={onClose} aria-label="إغلاق"><X size={14} aria-hidden /></button>
      </div>
      <div className="room-settings__tabs" role="tablist" aria-label="أقسام الإعدادات">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      <div className="room-settings__body" role="tabpanel">
        {tab === "audio" ? (
          <>
            {canPublish ? (
              <>
                <DevicePicker kind="audioinput" label="الميكروفون" onPicked={(id) => onDevice({ audioDeviceId: id })} />
                {micTrack && !microphoneTrack?.isMuted ? <MicMeter track={micTrack} /> : null}
                <Choice name="جودة الصوت" value={prefs.audioProfile} options={AUDIO_PROFILES} onChange={onAudioProfile} disabled={busy} />
              </>
            ) : null}
            {support.outputSelection ? (
              <DevicePicker kind="audiooutput" label="السماعة" onPicked={(id) => onDevice({ outputDeviceId: id })} />
            ) : null}
            <p className="room-hint">
              تبديل الجهاز فوري ولا يقطع الاتصال.{canPublish ? " تغيير جودة الصوت يعيد تشغيل الميكروفون لثانية." : ""}
            </p>
          </>
        ) : null}
        {tab === "video" && canPublish ? (
          <>
            <DevicePicker kind="videoinput" label="الكاميرا" onPicked={(id) => onDevice({ videoDeviceId: id })} />
            <Choice name="دقة الكاميرا" value={prefs.cameraQuality} options={CAMERA_QUALITIES} onChange={onCameraQuality} disabled={busy} />
            <p className="room-hint">ترى صورتك معكوسة كالمرآة؛ يراها الآخرون بالاتجاه الصحيح.</p>
          </>
        ) : null}
        {tab === "receive" ? <Choice name="جودة الاستقبال" value={prefs.receiveMode} options={RECEIVE_MODES} onChange={onReceiveMode} /> : null}
        {tab === "stats" ? <StatsView /> : null}
        {tab === "keys" ? (
          <dl className="room-keys">
            {canPublish ? (
              <>
                <div><dt><kbd>Ctrl</kbd> + <kbd>D</kbd></dt><dd>تشغيل/كتم الميكروفون</dd></div>
                <div><dt><kbd>Ctrl</kbd> + <kbd>E</kbd></dt><dd>تشغيل/إيقاف الكاميرا</dd></div>
                <div><dt>اضغط مطولاً على <kbd>المسافة</kbd></dt><dd>تحدّث مؤقتاً والميكروفون مكتوم</dd></div>
              </>
            ) : null}
            <div><dt><kbd>Esc</kbd></dt><dd>إغلاق القوائم ووضع التركيز</dd></div>
            <p className="room-hint">على ماك استخدم <kbd>⌘</kbd> بدل <kbd>Ctrl</kbd>.</p>
          </dl>
        ) : null}
      </div>
    </div>
  );
}
