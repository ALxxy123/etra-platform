# Browser video fixture

`lesson-video.webm` is a generated 12-second 160×90 test pattern with a quiet
440 Hz tone, encoded as VP8/Vorbis. It exercises actual decoding in Playwright's
bundled Chromium without depending on H.264 support or an external video host.
The tests mute playback. No third-party media or personal data is included.

Regenerate from the repository root with FFmpeg:

```sh
ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=size=160x90:rate=10 -f lavfi -i sine=frequency=440:sample_rate=8000 -t 12 -c:v libvpx -b:v 60k -c:a libvorbis -b:a 16k apps/web/e2e/fixtures/lesson-video.webm
```

The progress-accounting test deliberately replaces the media clock after the
real file has loaded so it can test long watch intervals deterministically.
A separate browser test uses native playback, pause and seek without replacing
media properties, then checks the user-visible failure for a missing file.
