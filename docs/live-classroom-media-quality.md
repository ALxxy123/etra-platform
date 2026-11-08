# Live room media quality (1.66.0)

All values live in `apps/web/prototype/pages/live-room/roomMedia.ts`. Publishing
and switching code is in `roomControls.ts`, and the settings UI is in
`RoomSettings.tsx`. The SDK is livekit-client 2.23 on the self-hosted SFU.

## Audio

| Profile | Capture | Encoder | When to use it |
| --- | --- | --- | --- |
| `voice` (default) | echo cancellation, noise suppression, AGC, voice isolation where supported | Opus 64 kbps, DTX, RED | laptop microphone, earbuds, ordinary rooms |
| `studio` | all browser processing off | Opus 128 kbps, no DTX, RED | USB/XLR microphone **with headphones** |

- The encoder settings (bitrate, DTX) are fixed at publish time. Switching the
  profile therefore republishes the microphone (`applyAudioProfile`): about one
  second of silence. If the microphone was muted, the choice is only recorded.
  The switch never turns it on.
- Audio is already published with `priority: high` by the SDK, so under
  congestion video degrades before speech.
- "Talking while muted" (`useMutedSpeechHint`) clones the already-open
  microphone track (muting disables the original, not the clone) and measures
  RMS locally. It never opens a microphone the user did not turn on, and it
  sends nothing. It needs about 1 s of speech in a 1.5 s window, then waits
  45 s before warning again.
- Push-to-talk: hold Space while muted. It is ignored while typing or while a
  control has keyboard focus. Toolbar buttons drop focus after a mouse click,
  so Space reaches push-to-talk instead of pressing the last button. Keyboard
  activation keeps focus.

## Camera

| Quality | Top layer | Simulcast below it |
| --- | --- | --- |
| `saver` | 640×360, 0.45 Mbps | 320×180 |
| `hd` (default) | 1280×720 @ 30, 1.7 Mbps | 320×180, 640×360 |
| `fullhd` | 1920×1080 @ 30, 3 Mbps | 320×180, 1280×720 |

Adaptive stream and dynacast mean only viewers who display a tile large pull
its top layer. The local self-view is mirrored (`room-mirror`) unless the
camera reports `facingMode: environment`.

## Screen share

| Mode | Capture | Encoder | Layers |
| --- | --- | --- | --- |
| `detail` (default) | 1080p @ 15, contentHint `detail` | 2.5 Mbps cap, maintain-resolution | **one** |
| `motion` | 720p @ 30, contentHint `motion` | 2 Mbps, maintain-framerate | default half layer |

Why text mode has exactly one layer: with `simulcast: true` and no
`screenShareSimulcastLayers`, livekit-client's
`computeDefaultScreenShareSimulcastPresets` adds a layer at half resolution
and the same frame rate. Adaptive stream picks it for any element narrower than
the full width, so a student on a normal ~880 px stage received 960×540. That
is the figure the 1.60 real-service run recorded. One layer means every viewer
gets the source resolution, and a congested viewer loses frames, not legibility.
Screen content is mostly static, so the real bitrate is usually far below
the cap. (The earlier experiment with an explicit 720p@5 fps layer gave viewers
5 fps. It stays removed.)

Screen-share audio is published as its own track (`startScreenShare`): stereo
128 kbps, no DTX, no RED. Before, `setScreenShareEnabled` gave it the
microphone's mono speech settings. The SDK still unpublishes both screen
tracks when the browser's own "Stop sharing" is used.

## Receiving (every participant)

| Mode | Effect |
| --- | --- |
| `auto` | adaptive stream decides (default) |
| `saver` | camera publications capped at `VideoQuality.LOW`; screen share untouched |
| `audio` | all video publications unsubscribed; a placeholder explains the empty screen |

The choice is re-applied on `TrackPublished`, `TrackSubscribed` and
`ParticipantConnected`. If the local link stays `Poor` for 15 s, the room
suggests a mode once per session.

Picture-in-picture: the screen-share bar shows a floating-window button where
`document.pictureInPictureEnabled` is true. The SDK treats an element in
picture-in-picture as visible, so adaptive stream does not pause it.

## Statistics tab

This tab reads `getSenderStats()` / `getReceiverStats()` every 2 s, and only
while it is open:

- outgoing resolution, frame rate, bitrate and `qualityLimitationReason` (CPU
  or bandwidth, explained in Arabic)
- incoming resolution, frame rate (from `framesDecoded`), bitrate, packet loss
  and codec

Nothing leaves the device. The 30 s telemetry sample is unchanged.

## Preferences

`localStorage["etra.room.media.v1"]` stores the profiles, receive mode and
device ids. The stored value is parsed strictly (`parsePrefs`): unknown values
fall back to the defaults, and device ids are length-bounded. Saved device ids
reach `getUserMedia` as bare values, which the spec treats as *ideal*, so a
missing device falls back instead of failing. Without storage the room works
with the defaults.

## Still to verify on real hardware

1. `pnpm test:classroom:real`: for a text share, the student's inbound video
   should now be the source size (previously 960×540).
2. Studio profile with a USB microphone and headphones (no echo, no pumping).
3. Picture-in-picture in Chrome, Edge and Safari, and the iOS fallback.
4. Full HD camera on a mid-range laptop: watch the statistics tab for `cpu`
   limitation.
