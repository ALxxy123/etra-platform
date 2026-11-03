import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { runProcess } from './ffmpeg';
import { transcodeUpload, uploadDirectory } from './transcode';

describe('processing deadlines', () => {
  it.each(['headers', 'body'])('bounds a hung source download (%s) and removes temporary files', async (phase) => {
    const root = await mkdtemp(join(tmpdir(), 'etra-timeout-'));
    const body = new Readable({ read() {} });
    const store = { readStream: vi.fn((_key: string, _signal?: AbortSignal) => phase === 'headers' ? new Promise<Readable>(() => {}) : Promise.resolve(body)) };
    try {
      await expect(transcodeUpload({
        store: store as never, bins: { ffmpeg: 'unused', ffprobe: 'unused' },
        uploadId: 'upload', originalKey: 'videos/upload/original', attempt: 1,
        tmpRoot: root, preset: 'ultrafast', threads: 1, timeoutMs: 50,
      })).rejects.toMatchObject({ code: 'TIMEOUT' });
      expect(await readdir(root)).toEqual([]);
      if (phase === 'body') expect(body.destroyed).toBe(true);
      expect(store.readStream.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
    } finally {
      body.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not spawn a process when its job has already been aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runProcess('nonexistent-binary', [], { timeoutMs: 50, signal: controller.signal })).resolves.toMatchObject({ aborted: true });
  });
});

it('aborts and drains sibling output uploads before reporting storage failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'etra-output-drain-'));
  try {
    await Promise.all(Array.from({ length: 9 }, (_, i) => writeFile(join(root, `${i}.m4s`), 'segment')));
    let pending = 0;
    let calls = 0;
    let aborted = 0;
    let releaseFailure!: () => void;
    const ready = new Promise<void>((resolve) => { releaseFailure = resolve; });
    const store = {
      async put(_key: string, _body: Buffer, _options: unknown, signal: AbortSignal) {
        const call = ++calls;
        pending++;
        try {
          if (call === 1) { await ready; throw new Error('storage unavailable'); }
          releaseFailure();
          await new Promise<void>((_resolve, reject) => {
            const abort = () => { aborted++; setTimeout(() => reject(new Error('aborted PUT has settled')), 25); };
            if (signal.aborted) abort();
            else signal.addEventListener('abort', abort, { once: true });
          });
        } finally { pending--; }
      },
    };
    await expect(uploadDirectory(store as never, root, 'videos/upload/hls/a1/', new AbortController().signal)).rejects.toMatchObject({ code: 'STORAGE' });
    expect(aborted).toBeGreaterThan(0);
    expect(pending).toBe(0);
    expect(calls).toBeLessThanOrEqual(6);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
