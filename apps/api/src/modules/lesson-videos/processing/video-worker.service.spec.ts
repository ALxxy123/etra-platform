import { afterEach, describe, expect, it, vi } from 'vitest';
import { VideoWorkerService, workerSettings } from './video-worker.service';
import { LEASE_RENEW_MS, failJob, renewLease, reportProgress } from './job-queue';
import { transcodeUpload, type TranscodeOptions } from './transcode';

vi.mock('./job-queue', async (original) => ({
  ...await original<typeof import('./job-queue')>(),
  renewLease: vi.fn(), reportProgress: vi.fn(), failJob: vi.fn(async () => 'lost'),
}));
vi.mock('./transcode', () => ({ transcodeUpload: vi.fn() }));

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('worker database outages', () => {
  it('aborts safely after renewal rejection and handles progress-write rejection', async () => {
    vi.useFakeTimers();
    vi.mocked(renewLease).mockRejectedValue(new Error('database unavailable'));
    vi.mocked(reportProgress).mockRejectedValue(new Error('database unavailable'));
    let options!: TranscodeOptions;
    vi.mocked(transcodeUpload).mockImplementation((value) => {
      options = value;
      value.onProgress?.(10);
      return new Promise((_resolve, reject) => value.signal?.addEventListener('abort', () => reject(new Error('lease lost')), { once: true }));
    });
    const store = { deletePrefix: vi.fn(async () => 0) };
    const worker = new VideoWorkerService({} as never, store as never, workerSettings({}, 'test'));
    const internals = worker as unknown as { running: boolean; runJob(job: { id: string; originalKey: string; attempt: number }): Promise<void> };
    internals.running = true;
    const done = internals.runJob({ id: 'upload', originalKey: 'videos/upload/original', attempt: 2 });
    await vi.advanceTimersByTimeAsync(LEASE_RENEW_MS);
    await done;
    expect(options.signal?.aborted).toBe(true);
    expect(reportProgress).toHaveBeenCalledWith(expect.anything(), 'upload', worker.workerId, 10, 2);
    expect(renewLease).toHaveBeenCalledWith(expect.anything(), 'upload', worker.workerId, 2);
    expect(failJob).toHaveBeenCalledOnce();
  });
});

describe('worker settings', () => {
  it('reads the timeout factor, falling back to the default when missing or out of range', () => {
    expect(workerSettings({}, 'test').timeoutFactor).toBe(2);
    expect(workerSettings({ VIDEO_WORKER_TIMEOUT_FACTOR: '1.5' }, 'test').timeoutFactor).toBe(1.5);
    expect(workerSettings({ VIDEO_WORKER_TIMEOUT_FACTOR: '0' }, 'test').timeoutFactor).toBe(2);
    expect(workerSettings({ VIDEO_WORKER_TIMEOUT_FACTOR: 'abc' }, 'test').timeoutFactor).toBe(2);
  });
});
