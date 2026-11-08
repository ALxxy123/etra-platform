import { useEffect, useRef, useState } from "react";
import {
  RoomEvent,
  Track,
  VideoQuality,
  type LocalAudioTrack,
  type LocalParticipant,
  type LocalVideoTrack,
  type RemoteTrackPublication,
  type RemoteVideoTrack,
  type Room,
} from "livekit-client";
import {
  AUDIO_PROFILES,
  CAMERA_QUALITIES,
  MutedSpeechDetector,
  SCREEN_AUDIO_PUBLISH,
  kbps,
  rms,
  screenShareCapture,
  screenSharePublish,
  type AudioProfile,
  type CameraQuality,
  type ReceiveMode,
  type ShareMode,
} from "./roomMedia";

/**
 * Screen share with separate publish options per track: the video gets the share
 * mode's encoding (one sharp layer for text), the tab/system audio gets stereo
 * 128 kbps without DTX. `setScreenShareEnabled` would apply one set of options to
 * both. Track end (the browser's own "Stop sharing") is handled by the SDK, which
 * unpublishes both screen sources.
 */
export async function startScreenShare(participant: LocalParticipant, mode: ShareMode, withAudio: boolean) {
  const tracks = await participant.createScreenTracks(screenShareCapture(withAudio, mode));
  try {
    for (const track of tracks) {
      if (track.kind === Track.Kind.Video) {
        await participant.publishTrack(track, { ...screenSharePublish(mode), source: Track.Source.ScreenShare });
      } else {
        await participant.publishTrack(track, { ...SCREEN_AUDIO_PUBLISH, source: Track.Source.ScreenShareAudio });
      }
    }
  } catch (error) {
    for (const track of tracks) {
      await participant.unpublishTrack(track, true).catch(() => track.stop());
    }
    throw error;
  }
}

function activeDevice(room: Room, kind: MediaDeviceKind) {
  const id = room.getActiveDevice(kind);
  return id && id !== "default" ? id : undefined;
}

/**
 * A profile switch needs new capture constraints *and* new encoder settings (DTX,
 * bitrate, simulcast ladder are fixed at publish time), so the track is
 * republished. A muted/absent track only records the choice for the next enable.
 */
export async function applyAudioProfile(room: Room, profile: AudioProfile) {
  const participant = room.localParticipant;
  const publication = participant.getTrackPublication(Track.Source.Microphone);
  const live = !!publication?.track && !publication.isMuted;
  if (publication?.track) await participant.unpublishTrack(publication.track, true);
  if (live) await enableMicrophone(room, profile);
}

export async function applyCameraQuality(room: Room, quality: CameraQuality) {
  const participant = room.localParticipant;
  const publication = participant.getTrackPublication(Track.Source.Camera);
  const live = !!publication?.track && !publication.isMuted;
  if (publication?.track) await participant.unpublishTrack(publication.track, true);
  if (live) await enableCamera(room, quality);
}

export function enableMicrophone(room: Room, profile: AudioProfile) {
  const { capture, publish } = AUDIO_PROFILES[profile];
  return room.localParticipant.setMicrophoneEnabled(true, { ...capture, deviceId: activeDevice(room, "audioinput") }, publish);
}

export function enableCamera(room: Room, quality: CameraQuality) {
  const { capture, publish } = CAMERA_QUALITIES[quality];
  return room.localParticipant.setCameraEnabled(true, { ...capture, deviceId: activeDevice(room, "videoinput") }, publish);
}

/**
 * Viewer-side receive policy, applied to every remote video publication now and
 * as new ones appear. "audio" unsubscribes video (adaptive stream stays in charge
 * when it is resubscribed); "saver" caps camera layers at LOW and leaves the
 * screen share alone so shared text stays readable.
 */
export function applyReceiveMode(room: Pick<Room, "remoteParticipants">, mode: ReceiveMode) {
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.videoTrackPublications.values()) {
      const remote = publication as RemoteTrackPublication;
      if (mode === "audio") {
        if (remote.isDesired) remote.setSubscribed(false);
        continue;
      }
      if (!remote.isDesired) {
        remote.setSubscribed(true);
        continue; // quality is applied again on TrackSubscribed
      }
      const low = mode === "saver" && remote.source === Track.Source.Camera;
      remote.setVideoQuality(low ? VideoQuality.LOW : VideoQuality.HIGH);
    }
  }
}

export function useReceiveMode(room: Room, mode: ReceiveMode) {
  useEffect(() => {
    const apply = () => applyReceiveMode(room, mode);
    apply();
    room.on(RoomEvent.TrackPublished, apply).on(RoomEvent.TrackSubscribed, apply).on(RoomEvent.ParticipantConnected, apply);
    return () => {
      room.off(RoomEvent.TrackPublished, apply).off(RoomEvent.TrackSubscribed, apply).off(RoomEvent.ParticipantConnected, apply);
    };
  }, [room, mode]);
}

/**
 * Warns "you are talking while muted". Analysis is local only, on a clone of the
 * already-open microphone track (muting disables the original, not the clone); a
 * microphone the user never turned on is never opened for this.
 */
export function useMutedSpeechHint(track: LocalAudioTrack | undefined, muted: boolean, onSpeech: () => void) {
  const callback = useRef(onSpeech);
  callback.current = onSpeech;
  useEffect(() => {
    const source = track?.mediaStreamTrack;
    if (!muted || !source || source.readyState !== "live" || typeof AudioContext === "undefined") return;
    let clone: MediaStreamTrack | undefined;
    let context: AudioContext | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      clone = source.clone();
      clone.enabled = true;
      context = new AudioContext();
      void context.resume().catch(() => undefined);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(new MediaStream([clone])).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const detector = new MutedSpeechDetector();
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        if (detector.push(rms(samples), Date.now())) callback.current();
      }, 100);
    } catch {
      // Best effort: some browsers refuse a second consumer of the capture.
    }
    return () => {
      if (timer) clearInterval(timer);
      clone?.stop();
      void context?.close().catch(() => undefined);
    };
  }, [track, muted]);
}

export type OutgoingStat = { width: number; height: number; fps: number; kbps?: number; limitation?: string };
export type IncomingStat = { owner: string; source: "camera" | "screen"; width?: number; height?: number; fps?: number; kbps?: number; lossPct?: number; codec?: string };
export type MediaStats = {
  camera?: OutgoingStat;
  screen?: OutgoingStat;
  microphone?: { kbps?: number; rttMs?: number };
  incoming: IncomingStat[];
};

type Counter = { bytes?: number; frames?: number; at: number };

/** Live diagnostics, sampled every 2 s only while the stats view is open. */
export function useMediaStats(room: Room, enabled: boolean) {
  const [stats, setStats] = useState<MediaStats>({ incoming: [] });
  useEffect(() => {
    if (!enabled) return;
    const previous = new Map<string, Counter>();
    let active = true;
    const outgoing = async (source: Track.Source) => {
      const track = room.localParticipant.getTrackPublication(source)?.track as LocalVideoTrack | undefined;
      if (!track || track.isMuted) return undefined;
      const layers = await track.getSenderStats().catch(() => []);
      if (!layers.length) return undefined;
      const top = layers.reduce((a, b) => (b.frameWidth * b.frameHeight > a.frameWidth * a.frameHeight ? b : a));
      const at = Date.now();
      const bytes = layers.reduce((sum, layer) => sum + (layer.bytesSent ?? 0), 0);
      const key = `out-${source}`;
      const prev = previous.get(key);
      previous.set(key, { bytes, at });
      return {
        width: top.frameWidth ?? 0,
        height: top.frameHeight ?? 0,
        fps: Math.round(top.framesPerSecond ?? 0),
        kbps: kbps(prev?.bytes, prev?.at, bytes, at),
        limitation: top.qualityLimitationReason,
      } satisfies OutgoingStat;
    };
    const sample = async () => {
      const at = Date.now();
      const next: MediaStats = { incoming: [] };
      next.camera = await outgoing(Track.Source.Camera);
      next.screen = await outgoing(Track.Source.ScreenShare);
      const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
      if (mic && !mic.isMuted) {
        const s = await mic.getSenderStats().catch(() => undefined);
        if (s) {
          const prev = previous.get("out-mic");
          previous.set("out-mic", { bytes: s.bytesSent, at });
          next.microphone = { kbps: kbps(prev?.bytes, prev?.at, s.bytesSent, at), rttMs: s.roundTripTime != null ? Math.round(s.roundTripTime * 1000) : undefined };
        }
      }
      for (const participant of room.remoteParticipants.values()) {
        for (const publication of participant.videoTrackPublications.values()) {
          const track = publication.track as RemoteVideoTrack | undefined;
          if (!track || publication.isMuted) continue;
          const s = await track.getReceiverStats().catch(() => undefined);
          if (!s) continue;
          const key = `in-${publication.trackSid}`;
          const prev = previous.get(key);
          previous.set(key, { bytes: s.bytesReceived, frames: s.framesDecoded, at });
          const lost = s.packetsLost ?? 0;
          const received = s.packetsReceived ?? 0;
          next.incoming.push({
            owner: participant.name || "مشارك",
            source: publication.source === Track.Source.ScreenShare ? "screen" : "camera",
            width: s.frameWidth,
            height: s.frameHeight,
            fps: prev?.frames != null && at > prev.at ? Math.round(((s.framesDecoded - prev.frames) * 1000) / (at - prev.at)) : undefined,
            kbps: kbps(prev?.bytes, prev?.at, s.bytesReceived, at),
            lossPct: lost + received > 0 ? Math.round((lost / (lost + received)) * 1000) / 10 : undefined,
            codec: s.mimeType?.replace(/^video\//i, "").toUpperCase(),
          });
        }
      }
      next.incoming.sort((a, b) => (a.source === b.source ? 0 : a.source === "screen" ? -1 : 1));
      if (active) setStats(next);
    };
    void sample();
    const timer = setInterval(() => void sample(), 2_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [room, enabled]);
  return stats;
}
