// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useState } from "react";
import type { Participant } from "livekit-client";
import { photoUrlAt } from "../../components/Avatar/photoUrl";
import "./room-avatars.css";

/**
 * A participant's platform photo, or a consistent coloured initial.
 *
 * The photo comes from the server-signed `avatar` token attribute (never
 * from the participant's own browser), so nobody can show a different face.
 */
export function avatarOf(participant: Pick<Participant, "attributes"> | undefined): string | null {
  const value = participant?.attributes?.avatar;
  return value && (value.startsWith("https://") || (value.startsWith("/") && !value.startsWith("//"))) ? value : null;
}

/** First letter of the first real word — skips titles such as «أ.» or «د.». */
export function initialOf(name: string) {
  const word = name.trim().split(/\s+/).find((part) => part.replace(/[.ـ]/g, "").length > 1);
  return (word ?? name.trim())[0]?.toLocaleUpperCase("ar") ?? "؟";
}

const HUES = [262, 222, 192, 162, 32, 342, 292, 12];

/** Same person, same colour, on every screen and every visit. */
export function hueFor(key: string) {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return HUES[Math.abs(hash) % HUES.length]!;
}

export function ParticipantAvatar({
  name,
  src,
  colorKey,
  size = 40,
  speaking = false,
  fluid = false,
  className = "",
}: {
  name: string;
  src: string | null | undefined;
  /** Stable key for the fallback colour (identity). */
  colorKey?: string;
  /** Pixels; with `fluid` it only sets the requested photo resolution. */
  size?: number;
  speaking?: boolean;
  /** Size comes from CSS (it scales with the tile). */
  fluid?: boolean;
  className?: string;
}) {
  const sized = src ? photoUrlAt(src, Math.round(size * 2)) : null;
  // A broken or blocked photo falls back to the initial, never a broken-image icon.
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = !!sized && failed !== sized;
  const hue = hueFor(colorKey ?? name);
  return (
    <span
      className={`room-avatar ${speaking ? "room-avatar--speaking" : ""} ${className}`.trim()}
      style={
        (fluid
          ? { ["--avatar-hue" as string]: hue }
          : { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.4)), ["--avatar-hue" as string]: hue }) as React.CSSProperties
      }
      aria-hidden
    >
      {showImage ? (
        <img src={sized!} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(sized)} />
      ) : (
        <span>{initialOf(name)}</span>
      )}
    </span>
  );
}
