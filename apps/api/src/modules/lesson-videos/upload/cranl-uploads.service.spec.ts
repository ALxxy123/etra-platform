import { afterEach, describe, expect, it, vi } from 'vitest';
import { CranlUploadsService } from './cranl-uploads.service';

const mentor = { id: 'mentor', role: 'MENTOR' } as never;
const mp4 = Buffer.concat([Buffer.from('0000001866747970', 'hex'), Buffer.alloc(56)]);

function fixture(initial: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = {
    id: 'upload', uploadedById: 'mentor', provider: 'CRANL', status: 'PENDING',
    processingStatus: 'UPLOADED', multipartUploadId: null,
    originalKey: 'videos/upload/original', fileName: 'درس.mp4',
    partSizeBytes: 8 * 1024 * 1024, partCount: 1, lastPartBytes: 64,
    ...initial,
  };
  const matches = (where: Record<string, unknown>) => Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === 'object' && 'in' in expected) {
      return (expected as { in: unknown[] }).in.includes(row[key]);
    }
    return row[key] === expected;
  });
  const model = {
    findFirst: vi.fn(async ({ where }) => matches(where) ? { ...row } : null),
    updateMany: vi.fn(async ({ where, data }) => {
      if (!matches(where)) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    }),
    update: vi.fn(async ({ data }) => Object.assign(row, data)),
    findMany: vi.fn(async () => []),
  };
  const store = {
    isConfigured: true,
    head: vi.fn(async () => ({ contentLength: 64 })),
    readRange: vi.fn(async () => mp4),
    listParts: vi.fn(async () => [{ partNumber: 1, size: 64, etag: 'etag' }]),
    completeMultipart: vi.fn(async () => undefined),
    deletePrefix: vi.fn(async () => 1),
    abortMultipart: vi.fn(async () => undefined),
    listChildPrefixes: vi.fn(async () => []),
    listMultipartUploads: vi.fn(async () => [] as { key: string; uploadId: string; initiated: Date }[]),
  };
  const prisma = { lessonVideoUpload: model, lessonVideoSubtitle: { upsert: vi.fn() } };
  const settings = { get: vi.fn(async () => 2048) };
  return {
    row, model, store, prisma,
    service: new CranlUploadsService(prisma as never, store as never, settings as never),
  };
}

afterEach(() => vi.unstubAllEnvs());

describe('CranL completion recovery and concurrency', () => {
  it('continues verification after restart persisted UPLOADED', async () => {
    vi.stubEnv('VIDEO_PROCESSING_MODE', 'hls');
    const { service, row, store } = fixture();
    await expect(service.complete(mentor, 'upload')).resolves.toMatchObject({ processingStatus: 'QUEUED' });
    expect(store.head).toHaveBeenCalledOnce();
    expect(store.readRange).toHaveBeenCalledOnce();
    expect(row.sizeMb).toBe(1);
  });

  it.each(['head', 'readRange'] as const)('recovers from a transient %s failure after multipart completion', async (operation) => {
    const { service, row, store } = fixture({ processingStatus: 'UPLOADING', multipartUploadId: 'multipart' });
    store[operation].mockRejectedValueOnce(new Error('temporary outage'));
    await expect(service.complete(mentor, 'upload')).rejects.toThrow(/الاتصال بمزوّد التخزين/);
    expect(row.processingStatus).toBe('UPLOADED');
    await expect(service.complete(mentor, 'upload')).resolves.toMatchObject({ processingStatus: 'QUEUED' });
    expect(store.completeMultipart).toHaveBeenCalledOnce();
  });

  it('verifies the object when a competing completion already consumed the multipart upload', async () => {
    const { service, store } = fixture({ processingStatus: 'UPLOADING', multipartUploadId: 'multipart' });
    store.completeMultipart.mockRejectedValueOnce(Object.assign(new Error('already completed'), { name: 'NoSuchUpload' }));
    await expect(service.complete(mentor, 'upload')).resolves.toMatchObject({ processingStatus: 'QUEUED' });
    expect(store.head).toHaveBeenCalledOnce();
  });

  it('does not move an active worker back to QUEUED after a delayed verification', async () => {
    const { service, row, store } = fixture();
    store.readRange.mockImplementationOnce(async () => {
      Object.assign(row, { processingStatus: 'PROCESSING', leaseOwner: 'worker' });
      return mp4;
    });
    await expect(service.complete(mentor, 'upload')).resolves.toMatchObject({ processingStatus: 'PROCESSING', leaseOwner: 'worker' });
  });

  it('cannot resurrect a cancelled upload while verification is in flight', async () => {
    const { service, row, store } = fixture();
    store.readRange.mockImplementationOnce(async () => {
      row.status = 'REJECTED';
      return mp4;
    });
    await expect(service.complete(mentor, 'upload')).rejects.toThrow(/أُلغي/);
    expect(row.status).toBe('REJECTED');
    expect(row.processingStatus).toBe('UPLOADED');
  });

  it('cannot reject/purge a video another request already queued', async () => {
    const { service, row, store } = fixture();
    store.readRange.mockImplementationOnce(async () => {
      row.processingStatus = 'PROCESSING';
      return Buffer.from('not a video');
    });
    await expect(service.complete(mentor, 'upload')).rejects.toThrow(/تغيّرت حالة/);
    expect(store.deletePrefix).not.toHaveBeenCalled();
    expect(row.status).toBe('PENDING');
  });

  it('returns completed state without touching storage again', async () => {
    const { service, store } = fixture({ processingStatus: 'READY' });
    await expect(service.complete(mentor, 'upload')).resolves.toMatchObject({ processingStatus: 'READY' });
    expect(store.head).not.toHaveBeenCalled();
  });

  it('does not disclose or complete another mentor upload', async () => {
    const { service, store } = fixture({ uploadedById: 'someone-else' });
    await expect(service.complete(mentor, 'upload')).rejects.toThrow(/غير موجودة/);
    expect(store.head).not.toHaveBeenCalled();
  });
});

describe('CranL subtitle verification', () => {
  it('rechecks the size from storage before accepting subtitles', async () => {
    const { service, store, prisma } = fixture();
    store.head.mockResolvedValueOnce({ contentLength: 2 * 1024 * 1024 + 1 });
    await expect(service.finalizeSubtitle(mentor, 'upload', { language: 'ar', label: 'العربية' })).rejects.toThrow(/حجم ملف الترجمة/);
    expect(prisma.lessonVideoSubtitle.upsert).not.toHaveBeenCalled();
  });

  it('rejects a WEBVTT prefix that is not a valid WebVTT header', async () => {
    const { service, store, prisma } = fixture();
    store.readRange.mockResolvedValueOnce(Buffer.from('WEBVTTgarbage\n'));
    await expect(service.finalizeSubtitle(mentor, 'upload', { language: 'ar', label: 'العربية' })).rejects.toThrow(/ليس بصيغة/);
    expect(prisma.lessonVideoSubtitle.upsert).not.toHaveBeenCalled();
  });
});

it('cleans up abandoned multipart uploads with no completed object prefix', async () => {
  const { service, store } = fixture();
  const old = new Date(Date.now() - 72 * 60 * 60 * 1000);
  const recent = new Date();
  const key = 'videos/11111111-1111-4111-8111-111111111111/original';
  store.listMultipartUploads.mockResolvedValueOnce([
    { key, uploadId: 'orphan', initiated: old },
    { key, uploadId: 'still-being-created', initiated: recent },
  ]);
  await service.cleanup(true);
  expect(store.abortMultipart).toHaveBeenCalledExactlyOnceWith(key, 'orphan');
  expect(store.listChildPrefixes).toHaveBeenCalledOnce();
});
