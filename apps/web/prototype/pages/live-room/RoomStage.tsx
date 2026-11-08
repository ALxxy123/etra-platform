// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  VideoTrack,
  isTrackReference,
  useConnectionQualityIndicator,
  useIsSpeaking,
  useIsMuted,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { ConnectionQuality, Track, facingModeFromLocalTrack, type LocalVideoTrack, type Participant } from "livekit-client";
import { Hand, Headphones, MicOff, Minus, Plus, Maximize, Monitor, PanelBottomClose, PanelBottomOpen, PictureInPicture, PictureInPicture2 } from "lucide-react";
import { ROLE_LABELS } from "../../lib/liveClassroom";
import { galleryGrid, mediaSupport, type LayoutMode } from "./roomMedia";
import { ParticipantAvatar, avatarOf } from "./ParticipantAvatar";
import { photoUrlAt } from "../../components/Avatar/photoUrl";


export function QualityBars({ participant }: { participant: Participant }) {
  const { quality } = useConnectionQualityIndicator({ participant });
  const level =
    quality === ConnectionQuality.Excellent ? 3 : quality === ConnectionQuality.Good ? 2 : quality === ConnectionQuality.Poor ? 1 : 0;
  const label =
    quality === ConnectionQuality.Excellent ? "ممتاز" : quality === ConnectionQuality.Good ? "جيد" : quality === ConnectionQuality.Poor ? "ضعيف" : quality === ConnectionQuality.Lost ? "منقطع" : "غير معروف";
  return (
    <span className={`room-quality room-quality--${level}`} role="img" aria-label={`جودة الاتصال: ${label}`} title={`جودة الاتصال: ${label}`}>
      <i /><i /><i />
    </span>
  );
}

function Tile({
  trackRef,
  hand,
  compact = false,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  hand: boolean;
  compact?: boolean;
}) {
  const participant = trackRef.participant;
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const hasVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted && !!trackRef.publication.track;
  const role = participant.attributes?.role;
  const name = participant.name || "مشارك";
  const photo = avatarOf(participant);
  // Self-view behaves like a mirror (what every call app does); others see it unmirrored.
  const mirror =
    hasVideo &&
    participant.isLocal &&
    trackRef.source === Track.Source.Camera &&
    facingModeFromLocalTrack(trackRef.publication.track as LocalVideoTrack).facingMode !== "environment";
  return (
    <figure className={`room-tile ${speaking ? "room-tile--speaking" : ""} ${compact ? "room-tile--compact" : ""}`}>
      {hasVideo ? (
        <VideoTrack trackRef={trackRef} className={`room-tile__video ${mirror ? "room-mirror" : ""}`} />
      ) : (
        <div className="room-tile__avatar" aria-hidden>
          {/* The account photo, softly blurred behind, fills the tile like a cover. */}
          {photo ? <span className="room-tile__backdrop" style={{ backgroundImage: `url("${photoUrlAt(photo, 160).replace(/"/g, "%22")}")` }} /> : null}
          <ParticipantAvatar
            name={name}
            src={photo}
            colorKey={participant.identity}
            size={compact ? 64 : 160}
            fluid
            speaking={speaking}
            className="room-tile__face"
          />
        </div>
      )}
      <figcaption className="room-tile__label">
        {micMuted ? <MicOff size={14} aria-label="الميكروفون مكتوم" /> : null}
        <span className="room-tile__name">{name}</span>
        {role && role !== "participant" && role !== "student" ? <span className="room-badge">{ROLE_LABELS[role] ?? role}</span> : null}
        {hand ? <Hand size={14} className="room-tile__hand" aria-label="رفع يده" /> : null}
        <QualityBars participant={participant} />
      </figcaption>
    </figure>
  );
}

type Zoom = "fit" | 1 | 1.5 | 2;
const ZOOMS: Zoom[] = ["fit", 1, 1.5, 2];

function ScreenView({ trackRef, audioOnly = false }: { trackRef: TrackReferenceOrPlaceholder; audioOnly?: boolean }) {
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [floating, setFloating] = useState(false);
  const [natural, setNatural] = useState({ width: 1920, height: 1080 });
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const publication = isTrackReference(trackRef) ? trackRef.publication : undefined;
  const owner = trackRef.participant.name || "مشارك";

  useEffect(() => {
    const track = publication?.track;
    if (!track) return;
    const update = () => {
      const element = track.attachedElements[0] as HTMLVideoElement | undefined;
      if (element?.videoWidth) setNatural({ width: element.videoWidth, height: element.videoHeight });
    };
    const timer = setInterval(update, 1_000);
    update();
    return () => clearInterval(timer);
  }, [publication?.track]);

  // Floating window: follow the shared screen while working in your own editor.
  // The SDK keeps an element in picture-in-picture "visible" for adaptive stream.
  const pipSupported = mediaSupport().pictureInPicture;
  const videoElement = () => publication?.track?.attachedElements[0] as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | undefined;
  useEffect(() => {
    const element = videoElement();
    if (!element) return;
    const enter = () => setFloating(true);
    const leave = () => setFloating(false);
    element.addEventListener("enterpictureinpicture", enter);
    element.addEventListener("leavepictureinpicture", leave);
    return () => {
      element.removeEventListener("enterpictureinpicture", enter);
      element.removeEventListener("leavepictureinpicture", leave);
    };
  });
  const toggleFloating = async () => {
    const doc = document as Document & { pictureInPictureElement?: Element | null; exitPictureInPicture?: () => Promise<void> };
    try {
      if (doc.pictureInPictureElement) await doc.exitPictureInPicture?.();
      else await videoElement()?.requestPictureInPicture?.();
    } catch {
      // Refused (no user gesture, or disabled by the browser): nothing to undo.
    }
  };

  const index = ZOOMS.indexOf(zoom);
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  const scaled = zoom === "fit" ? undefined : { width: (natural.width * zoom) / dpr, height: (natural.height * zoom) / dpr };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (zoom === "fit" || !scroller.current) return;
    drag.current = { x: event.clientX, y: event.clientY, left: scroller.current.scrollLeft, top: scroller.current.scrollTop };
    scroller.current.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current || !scroller.current) return;
    scroller.current.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
    scroller.current.scrollTop = drag.current.top - (event.clientY - drag.current.y);
  };

  return (
    <div className="room-screen" aria-label={`مشاركة شاشة ${owner}`}>
      <div
        ref={scroller}
        className={`room-screen__viewport ${zoom === "fit" ? "room-screen__viewport--fit" : "room-screen__viewport--zoom"}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        {isTrackReference(trackRef) && !audioOnly ? (
          <VideoTrack trackRef={trackRef} className="room-screen__video" style={scaled} />
        ) : null}
        {audioOnly ? (
          <div className="room-screen__off">
            <Headphones size={28} aria-hidden />
            <p>{owner} يشارك شاشته. استلام الفيديو متوقف («صوت فقط»)؛ غيّره من الإعدادات ← الاستقبال.</p>
          </div>
        ) : null}
      </div>
      <div className="room-screen__bar" role="group" aria-label="تكبير الشاشة المشتركة">
        <span className="room-screen__owner">
          <Monitor size={14} aria-hidden /> {owner} · {natural.width}×{natural.height}
        </span>
        <button type="button" className="room-chip" onClick={() => setZoom(ZOOMS[Math.max(0, index - 1)]!)} disabled={index <= 0} aria-label="تصغير">
          <Minus size={14} aria-hidden />
        </button>
        <span className="room-screen__zoom" aria-live="polite">{zoom === "fit" ? "ملاءمة" : `${Math.round(zoom * 100)}٪`}</span>
        <button type="button" className="room-chip" onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, index + 1)]!)} disabled={index >= ZOOMS.length - 1} aria-label="تكبير">
          <Plus size={14} aria-hidden />
        </button>
        <button type="button" className="room-chip" onClick={() => setZoom("fit")} disabled={zoom === "fit"} aria-label="ملاءمة للشاشة">
          <Maximize size={14} aria-hidden />
        </button>
        {pipSupported && !audioOnly && publication?.track ? (
          <button
            type="button"
            className="room-chip"
            onClick={() => void toggleFloating()}
            aria-pressed={floating}
            aria-label={floating ? "إرجاع العرض إلى الصفحة" : "نافذة عائمة فوق برامجك"}
            title="تابع الشرح في نافذة صغيرة فوق محرّرك"
          >
            <PictureInPicture size={14} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

const MAX_GALLERY = 20;

export function RoomStage({
  cameras,
  screens,
  speakers,
  mode,
  hands,
  waitingLabel,
  audioOnly = false,
}: {
  cameras: TrackReferenceOrPlaceholder[];
  screens: TrackReferenceOrPlaceholder[];
  speakers: Participant[];
  mode: LayoutMode;
  hands: Set<string>;
  waitingLabel: string;
  audioOnly?: boolean;
}) {
  const [stageRef, size] = useSize<HTMLDivElement>();
  const [strip, setStrip] = useState(true);
  const [pip, setPip] = useState(true);
  const screen = screens[0];

  // Speaker priority: the person talking, then host/cohost, then anyone with video.
  const ordered = useMemo(() => {
    const rank = (ref: TrackReferenceOrPlaceholder) => {
      const role = ref.participant.attributes?.role;
      const speakingIndex = speakers.findIndex((p) => p.identity === ref.participant.identity);
      return (speakingIndex >= 0 ? 0 : 10) + (role === "host" ? 0 : role === "cohost" || role === "moderator" ? 1 : 2) + (isTrackReference(ref) ? 0 : 3);
    };
    return [...cameras].sort((a, b) => rank(a) - rank(b));
  }, [cameras, speakers]);

  if (!screen && !ordered.length) {
    return (
      <div className="room-stage room-stage--empty" ref={stageRef}>
        <div className="room-empty">
          <span className="room-empty__pulse" aria-hidden />
          <p>{waitingLabel}</p>
        </div>
      </div>
    );
  }

  if (screen && mode !== "gallery") {
    const presenterCamera = ordered.find((ref) => ref.participant.identity === screen.participant.identity && isTrackReference(ref));
    const others = ordered.filter((ref) => ref !== presenterCamera);
    return (
      <div className={`room-stage room-stage--screen ${strip && others.length ? "" : "room-stage--strip-hidden"}`} ref={stageRef}>
        <div className="room-stage__main">
          <ScreenView trackRef={screen} audioOnly={audioOnly} />
          {presenterCamera && pip ? (
            <div className="room-pip">
              <Tile trackRef={presenterCamera} hand={hands.has(presenterCamera.participant.identity)} compact />
            </div>
          ) : null}
          <div className="room-stage__tools">
            {presenterCamera ? (
              <button type="button" className="room-chip" aria-pressed={pip} onClick={() => setPip((v) => !v)}>
                <PictureInPicture2 size={14} aria-hidden /> {pip ? "إخفاء الكاميرا" : "إظهار الكاميرا"}
              </button>
            ) : null}
            {others.length ? (
              <button type="button" className="room-chip" aria-pressed={strip} onClick={() => setStrip((v) => !v)}>
                {strip ? <PanelBottomClose size={14} aria-hidden /> : <PanelBottomOpen size={14} aria-hidden />} {strip ? "إخفاء المصغّرات" : "إظهار المصغّرات"}
              </button>
            ) : null}
          </div>
        </div>
        {strip && others.length ? (
          <div className="room-strip" aria-label="المشاركون">
            {others.slice(0, 8).map((ref) => (
              <Tile key={`${ref.participant.identity}-${ref.source}`} trackRef={ref} hand={hands.has(ref.participant.identity)} compact />
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  const speakerMode = mode === "speaker" || (mode === "auto" && ordered.length <= 2 && !screen);
  if (speakerMode && ordered.length > 1) {
    const [main, ...rest] = ordered;
    return (
      <div className="room-stage room-stage--speaker" ref={stageRef}>
        <div className="room-stage__main">
          <Tile trackRef={main!} hand={hands.has(main!.participant.identity)} />
        </div>
        <div className="room-strip" aria-label="المشاركون">
          {rest.slice(0, 8).map((ref) => (
            <Tile key={`${ref.participant.identity}-${ref.source}`} trackRef={ref} hand={hands.has(ref.participant.identity)} compact />
          ))}
        </div>
      </div>
    );
  }

  const tiles = [...(screen ? [screen] : []), ...ordered].slice(0, MAX_GALLERY);
  const grid = galleryGrid(tiles.length, size.width, size.height);
  return (
    <div className="room-stage room-stage--gallery" ref={stageRef}>
      <div className="room-grid" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${grid.rows}, minmax(0, 1fr))` }}>
        {tiles.map((ref) =>
          ref.source === Track.Source.ScreenShare ? (
            <div key="screen" className="room-grid__screen"><ScreenView trackRef={ref} audioOnly={audioOnly} /></div>
          ) : (
            <Tile key={`${ref.participant.identity}-${ref.source}`} trackRef={ref} hand={hands.has(ref.participant.identity)} />
          ),
        )}
      </div>
      {cameras.length + (screen ? 1 : 0) > MAX_GALLERY ? (
        <p className="room-stage__overflow">يُعرض أول {MAX_GALLERY} مشاركاً؛ البقية في قائمة المشاركين.</p>
      ) : null}
    </div>
  );
}
