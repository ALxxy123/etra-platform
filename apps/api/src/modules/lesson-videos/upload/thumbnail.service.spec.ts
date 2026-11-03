import { Readable } from 'node:stream';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LessonVideoThumbnailService, MAX_THUMBNAIL_BYTES, normalizedThumbnail, readThumbnailBytes } from './thumbnail.service';

const mentor = { id: 'mentor', role: 'MENTOR' } as never;
const outsider = { id: 'outsider', role: 'MENTOR' } as never;
const admin = { id: 'admin', role: 'ADMIN' } as never;

async function picture(format: 'png' | 'jpeg' | 'webp' = 'png') {
  return sharp({ create: { width: 160, height: 90, channels: 3, background: '#123456' } }).toFormat(format).toBuffer();
}

function fixture(bytes: Buffer, initial: Record<string, unknown> = {}) {
  vi.stubEnv('JWT_ACCESS_SECRET', 'thumbnail-unit-test-key-32-characters');
  const row = { id: 'upload', uploadedById: 'mentor', provider: 'CRANL', status: 'PENDING', processingStatus: 'READY', thumbnailKey: 'videos/upload/hls/thumb.jpg', ...initial };
  const matches = (where: Record<string, unknown>) => Object.entries(where).every(([key, value]) =>
    value && typeof value === 'object' && 'in' in value
      ? (value as { in: unknown[] }).in.includes(row[key as keyof typeof row])
      : row[key as keyof typeof row] === value,
  );
  const model = {
    findFirst: vi.fn(async ({ where }) => matches(where) ? { ...row } : null),
    findUnique: vi.fn(async () => ({ ...row })),
    updateMany: vi.fn(async ({ where, data }) => {
      if (!matches(where)) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    }),
  };
  const store = {
    isConfigured: true,
    presignPut: vi.fn(async () => 'https://private-storage.test/temporary-put'),
    head: vi.fn(async () => ({ contentLength: bytes.length, contentType: 'image/png' })),
    readStream: vi.fn(async () => Readable.from([bytes])),
    put: vi.fn(async () => undefined),
    deletePrefix: vi.fn(async () => 1),
  };
  const service = new LessonVideoThumbnailService({ lessonVideoUpload: model } as never, store as never);
  const ticket = () => service.uploadUrl(mentor, 'upload', { contentType: 'image/png', sizeBytes: bytes.length });
  return { service, row, model, store, ticket };
}

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe('private custom lesson thumbnails', () => {
  it('aborts and destroys a stalled S3 body at its deadline', async () => {
    vi.useFakeTimers();
    const stream = new Readable({ read() { /* Storage stopped producing bytes. */ } });
    const readStream = vi.fn(async (_key: string, _signal?: AbortSignal) => stream);
    const result = readThumbnailBytes({ readStream }, 'poster', 100, 1000);
    const assertion = expect(result).rejects.toThrow(/مهلة قراءة/);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(stream.destroyed).toBe(true);
    expect(readStream.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also times out before S3 headers arrive and destroys a late body', async () => {
    vi.useFakeTimers();
    let resolve!: (stream: Readable) => void;
    const readStream = vi.fn(() => new Promise<Readable>((done) => { resolve = done; }));
    const result = readThumbnailBytes({ readStream }, 'poster', 100, 1000);
    const assertion = expect(result).rejects.toThrow(/مهلة قراءة/);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    const late = Readable.from([Buffer.alloc(100)]);
    resolve(late);
    await Promise.resolve();
    expect(late.destroyed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each(['png', 'jpeg', 'webp'] as const)('decodes %s and returns metadata-free JPEG pixels', async (format) => {
    const output = await normalizedThumbnail(await picture(format), `image/${format}`);
    const meta = await sharp(output).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 160, height: 90 });
    expect(meta.exif).toBeUndefined();
  });

  it('rejects SVG, forged MIME and a truncated image with a valid signature', async () => {
    await expect(normalizedThumbnail(Buffer.from('<svg/>'), 'image/png')).rejects.toThrow();
    await expect(normalizedThumbnail(await picture(), 'image/jpeg')).rejects.toThrow();
    await expect(normalizedThumbnail(Buffer.from('89504e470d0a1a0a', 'hex'), 'image/png')).rejects.toThrow();
  });

  it('rejects images too small to be a poster', async () => {
    const bytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'white' } }).png().toBuffer();
    await expect(normalizedThumbnail(bytes, 'image/png')).rejects.toThrow(/أبعادها/);
  });

  it('issues a bounded private ticket and atomically replaces the poster only after decode', async () => {
    const { service, ticket, row, store } = fixture(await picture());
    const upload = await ticket();
    expect(store.presignPut).toHaveBeenCalledWith('videos/upload/thumbnail-pending', 'image/png', expect.any(Number), 600);
    expect(row.thumbnailKey).toBe('videos/upload/hls/thumb.jpg');
    await expect(service.finalize(mentor, 'upload', upload.token)).resolves.toEqual({ ok: true });
    expect(row.thumbnailKey).toMatch(/^videos\/upload\/thumbnails\/custom-[a-f0-9-]+\.jpg$/);
    const written = store.put.mock.calls[0] as unknown as [string, Buffer, { contentType: string }];
    expect(written[2].contentType).toBe('image/jpeg');
    expect((await sharp(written[1]).metadata()).format).toBe('jpeg');
    // Retain the generated poster; only replaced custom posters are cleaned up.
    expect(store.deletePrefix).not.toHaveBeenCalledWith('videos/upload/hls/thumb.jpg');
    await service.finalize(mentor, 'upload', upload.token);
    expect(store.put).toHaveBeenCalledOnce();
  });

  it('denies another mentor, a non-ready or rejected upload, and allows admin ownership', async () => {
    const { service, store } = fixture(await picture());
    await expect(service.uploadUrl(outsider, 'upload', { contentType: 'image/png', sizeBytes: 100 })).rejects.toThrow(/غير موجود/);
    expect(store.presignPut).not.toHaveBeenCalled();
    await expect(service.uploadUrl(admin, 'upload', { contentType: 'image/png', sizeBytes: 100 })).resolves.toHaveProperty('token');
    await expect(fixture(await picture(), { processingStatus: 'PROCESSING' }).ticket()).rejects.toThrow();
    await expect(fixture(await picture(), { status: 'REJECTED' }).ticket()).rejects.toThrow();
  });

  it('rejects oversized tickets before creating any signed URL', async () => {
    const { service, store } = fixture(await picture());
    await expect(service.uploadUrl(mentor, 'upload', { contentType: 'image/png', sizeBytes: MAX_THUMBNAIL_BYTES + 1 })).rejects.toThrow(/5/);
    expect(store.presignPut).not.toHaveBeenCalled();
  });

  it('binds finalization to user and video and rejects a tampered or expired ticket', async () => {
    const { service, ticket, store } = fixture(await picture());
    const { token } = await ticket();
    await expect(service.finalize(outsider, 'upload', token)).rejects.toThrow(/التذكرة/);
    await expect(service.finalize(mentor, 'another-upload', token)).rejects.toThrow(/التذكرة/);
    await expect(service.finalize(mentor, 'upload', `x${token}`)).rejects.toThrow(/التذكرة/);
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 601_000);
    await expect(service.finalize(mentor, 'upload', token)).rejects.toThrow(/صلاحية/);
    now.mockRestore();
    expect(store.readStream).not.toHaveBeenCalled();
  });

  it('rejects missing bytes, corrupt pixels and storage streams larger than declared without replacing old poster', async () => {
    const { service, ticket, store, row } = fixture(await picture());
    const { token } = await ticket();
    store.head.mockResolvedValueOnce({ contentLength: 1, contentType: 'image/png' });
    await expect(service.finalize(mentor, 'upload', token)).rejects.toThrow(/كاملة/);
    store.readStream.mockResolvedValueOnce(Readable.from([Buffer.alloc(MAX_THUMBNAIL_BYTES + 1)]));
    await expect(service.finalize(mentor, 'upload', token)).rejects.toThrow(/الحجم/);
    const invalid = fixture(Buffer.alloc(20));
    await expect(invalid.service.finalize(mentor, 'upload', (await invalid.ticket()).token)).rejects.toThrow(/سليمة/);
    expect(row.thumbnailKey).toBe('videos/upload/hls/thumb.jpg');
    expect(store.put).not.toHaveBeenCalled();
    expect(invalid.store.put).not.toHaveBeenCalled();
  });

  it('does not attach a poster when the upload is rejected while the image is decoding', async () => {
    const { service, ticket, row, store } = fixture(await picture());
    const { token } = await ticket();
    store.put.mockImplementationOnce(async () => { row.status = 'REJECTED'; });
    await expect(service.finalize(mentor, 'upload', token)).rejects.toThrow(/تغيّرت/);
    expect(row.thumbnailKey).toBe('videos/upload/hls/thumb.jpg');
    expect(store.deletePrefix).toHaveBeenCalledWith(expect.stringContaining('/thumbnails/custom-'));
  });

  it('cleans the normalized object if database persistence fails before commit', async () => {
    const { service, ticket, row, model, store } = fixture(await picture());
    const { token } = await ticket();
    model.updateMany.mockRejectedValueOnce(new Error('database disconnected before commit'));
    await expect(service.finalize(mentor, 'upload', token)).rejects.toThrow(/تعذّر حفظ الصورة/);
    expect(row.thumbnailKey).toBe('videos/upload/hls/thumb.jpg');
    const writtenKey = (store.put.mock.calls[0] as unknown as [string])[0];
    expect(store.deletePrefix).toHaveBeenCalledWith(writtenKey);
    expect(store.deletePrefix).not.toHaveBeenCalledWith(row.thumbnailKey);
  });

  it('preserves a committed poster when the update response is lost', async () => {
    const { service, ticket, row, model, store } = fixture(await picture());
    const { token } = await ticket();
    model.updateMany.mockImplementationOnce(async ({ data }) => {
      Object.assign(row, data);
      throw new Error('connection lost after commit');
    });
    await expect(service.finalize(mentor, 'upload', token)).resolves.toEqual({ ok: true });
    expect(row.thumbnailKey).toContain('/thumbnails/custom-');
    expect(store.deletePrefix).not.toHaveBeenCalledWith(row.thumbnailKey);
    await service.finalize(mentor, 'upload', token);
    expect(store.put).toHaveBeenCalledOnce();
  });

  it('keeps a possibly committed poster when database readback is unavailable', async () => {
    const { service, ticket, model, store } = fixture(await picture());
    const { token } = await ticket();
    model.updateMany.mockRejectedValueOnce(new Error('ambiguous persistence failure'));
    model.findUnique.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(service.finalize(mentor, 'upload', token)).rejects.toThrow(/تأكيد حفظ الصورة/);
    expect(store.deletePrefix).not.toHaveBeenCalled();
  });
});
