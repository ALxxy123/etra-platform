import { describe, expect, it, vi } from "vitest";
import { Track, VideoQuality } from "livekit-client";
import { applyAudioProfile, applyReceiveMode, startScreenShare } from "./roomControls";
import { AUDIO_PROFILES } from "./roomMedia";

function remotePublication(source: Track.Source, desired = true) {
  return {
    source,
    isDesired: desired,
    setSubscribed: vi.fn(),
    setVideoQuality: vi.fn(),
  };
}

function fakeRoom(publications: ReturnType<typeof remotePublication>[]) {
  return {
    remoteParticipants: new Map([["p1", { videoTrackPublications: new Map(publications.map((p, i) => [`t${i}`, p])) }]]),
  } as never;
}

describe("Receive modes", () => {
  it("saver caps cameras at LOW and keeps the shared screen at full quality", () => {
    const camera = remotePublication(Track.Source.Camera);
    const screen = remotePublication(Track.Source.ScreenShare);
    applyReceiveMode(fakeRoom([camera, screen]), "saver");
    expect(camera.setVideoQuality).toHaveBeenCalledWith(VideoQuality.LOW);
    expect(screen.setVideoQuality).toHaveBeenCalledWith(VideoQuality.HIGH);
  });
  it("audio-only unsubscribes every video, and auto resubscribes it", () => {
    const camera = remotePublication(Track.Source.Camera);
    const screen = remotePublication(Track.Source.ScreenShare);
    applyReceiveMode(fakeRoom([camera, screen]), "audio");
    expect(camera.setSubscribed).toHaveBeenCalledWith(false);
    expect(screen.setSubscribed).toHaveBeenCalledWith(false);
    const off = remotePublication(Track.Source.Camera, false);
    applyReceiveMode(fakeRoom([off]), "auto");
    expect(off.setSubscribed).toHaveBeenCalledWith(true);
    expect(off.setVideoQuality).not.toHaveBeenCalled(); // applied on TrackSubscribed
  });
});

describe("Screen share publishing", () => {
  const tracks = () => [
    { kind: Track.Kind.Video, stop: vi.fn() },
    { kind: Track.Kind.Audio, stop: vi.fn() },
  ];
  it("publishes video with the share mode and audio with stereo music settings", async () => {
    const created = tracks();
    const participant = { createScreenTracks: vi.fn().mockResolvedValue(created), publishTrack: vi.fn().mockResolvedValue({}), unpublishTrack: vi.fn() };
    await startScreenShare(participant as never, "detail", true);
    expect(participant.createScreenTracks).toHaveBeenCalledWith(expect.objectContaining({ audio: true, contentHint: "detail" }));
    expect(participant.publishTrack).toHaveBeenNthCalledWith(1, created[0], expect.objectContaining({ source: Track.Source.ScreenShare, simulcast: false }));
    expect(participant.publishTrack).toHaveBeenNthCalledWith(2, created[1], expect.objectContaining({ source: Track.Source.ScreenShareAudio, dtx: false }));
  });
  it("releases the captured screen if publishing fails", async () => {
    const created = tracks();
    const participant = {
      createScreenTracks: vi.fn().mockResolvedValue(created),
      publishTrack: vi.fn().mockRejectedValue(new Error("publish failed")),
      unpublishTrack: vi.fn().mockRejectedValue(new Error("not published")),
    };
    await expect(startScreenShare(participant as never, "motion", true)).rejects.toThrow("publish failed");
    expect(created[0]!.stop).toHaveBeenCalled();
    expect(created[1]!.stop).toHaveBeenCalled();
  });
});

describe("Audio profile switch", () => {
  const room = (muted: boolean) => {
    const track = { id: "mic" };
    const participant = {
      getTrackPublication: vi.fn().mockReturnValue({ track, isMuted: muted }),
      unpublishTrack: vi.fn().mockResolvedValue(undefined),
      setMicrophoneEnabled: vi.fn().mockResolvedValue(undefined),
    };
    return { localParticipant: participant, getActiveDevice: () => "mic-2", track };
  };
  it("republishes a live microphone with the new capture and encoder settings", async () => {
    const r = room(false);
    await applyAudioProfile(r as never, "studio");
    expect(r.localParticipant.unpublishTrack).toHaveBeenCalledWith(r.track, true);
    expect(r.localParticipant.setMicrophoneEnabled).toHaveBeenCalledWith(
      true,
      { ...AUDIO_PROFILES.studio.capture, deviceId: "mic-2" },
      AUDIO_PROFILES.studio.publish,
    );
  });
  it("never turns on a microphone the user had muted", async () => {
    const r = room(true);
    await applyAudioProfile(r as never, "voice");
    expect(r.localParticipant.unpublishTrack).toHaveBeenCalled();
    expect(r.localParticipant.setMicrophoneEnabled).not.toHaveBeenCalled();
  });
});
