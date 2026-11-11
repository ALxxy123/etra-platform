import { afterEach, describe, expect, it, vi } from 'vitest';
import { LessonVideoPlaybackService } from './lesson-video-playback.service';
import { signPlaybackToken } from './playback-token';
import { CranlS3VideoStore } from '../storage/cranl-s3.store';

const secret = 'test-playback-secret-at-least-32-characters';

function fixture() {
  vi.stubEnv('VIDEO_PLAYBACK_SECRET', secret);
  const now = Math.floor(Date.now() / 1000);
  const upload = {
    id: 'upload', provider: 'CRANL', processingStatus: 'READY', playbackFormat: 'hls',
    manifestKey: 'videos/upload/hls/a1/master.m3u8', status: 'APPROVED',
    activeIn: { id: 'lesson', deletedAt: null }, uploadedById: 'mentor',
    renditions: [{ name: '360p', width: 640, height: 360, bandwidth: 800000 }],
  };
  const prisma = {
    lessonVideoUpload: { findUnique: vi.fn(async () => upload) },
    user: { findFirst: vi.fn(async () => ({ id: 'student', email: 'student@etra.test', fullName: 'Student', role: 'STUDENT' })) },
  };
  const access = { ensureCanAccessLessonVideo: vi.fn(async () => ({ lesson: { id: 'lesson', videoUploadId: 'upload' } })) };
  const store = {
    readText: vi.fn(async () => '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\nseg_00000.m4s\n#EXT-X-ENDLIST'),
    presignGet: vi.fn(async (_key: string, ttl: number) => `https://bucket.test/segment?ttl=${ttl}`),
  };
  const token = (expires = now + 10, scope: 'watch' | 'review' = 'watch') => signPlaybackToken({ u: 'upload', s: 'student', e: expires, k: scope }, Buffer.from(secret));
  return { now, upload, prisma, access, store, token, service: new LessonVideoPlaybackService(prisma as never, access as never, store as never) };
}

afterEach(() => vi.unstubAllEnvs());

describe('protected playlists', () => {
  it('never signs a segment beyond the remaining session lifetime', async () => {
    const { service, store, token } = fixture();
    await service.playlist(token(), '360p');
    for (const [, ttl] of store.presignGet.mock.calls) {
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(10);
    }
  });

  it('denies a disabled account even when its bearer token has not expired', async () => {
    const { service, prisma, store, token } = fixture();
    prisma.user.findFirst.mockResolvedValueOnce(null as never);
    await expect(service.playlist(token(), '360p')).rejects.toThrow(/لم تعد جلسة/);
    expect(store.presignGet).not.toHaveBeenCalled();
  });

  it('rechecks current lesson entitlement before reading or signing playlists', async () => {
    const { service, access, store, token } = fixture();
    access.ensureCanAccessLessonVideo.mockRejectedValueOnce(new Error('access revoked'));
    await expect(service.playlist(token(), '360p')).rejects.toThrow('access revoked');
    expect(store.readText).not.toHaveBeenCalled();
    expect(store.presignGet).not.toHaveBeenCalled();
  });

  it('denies a review session after its owner loses the mentor role', async () => {
    const { service, upload, store, token } = fixture();
    upload.uploadedById = 'student';
    await expect(service.playlist(token(undefined, 'review'), '360p')).rejects.toThrow(/صلاحية معاينة/);
    expect(store.presignGet).not.toHaveBeenCalled();
  });
});

it('S3 signing preserves an expiry shorter than a minute', async () => {
  const store = new CranlS3VideoStore({
    VIDEO_S3_ENDPOINT: 'https://s3.example.test', VIDEO_S3_BUCKET: 'private-videos',
    VIDEO_S3_ACCESS_KEY_ID: 'test-access-key', VIDEO_S3_SECRET_ACCESS_KEY: 'test-secret-key',
  });
  const url = await store.presignGet('videos/test/segment.m4s', 10);
  expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('10');
});

describe('public preview playback (no account)', () => {
  const previewToken = (now: number) =>
    signPlaybackToken({ u: 'upload', s: 'guest', e: now + 10, k: 'preview' }, Buffer.from(secret));

  function previewFixture() {
    const base = fixture();
    const findPublicPreviewLesson = vi.fn(async () => ({ id: 'lesson', videoUploadId: 'upload' }));
    Object.assign(base.access, { findPublicPreviewLesson });
    return { ...base, findPublicPreviewLesson };
  }

  it('serves a preview playlist without looking up any user or enrollment', async () => {
    const { service, prisma, access, store, now, findPublicPreviewLesson } = previewFixture();
    await service.playlist(previewToken(now), '360p');
    expect(findPublicPreviewLesson).toHaveBeenCalledWith('lesson');
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
    expect(access.ensureCanAccessLessonVideo).not.toHaveBeenCalled();
    expect(store.presignGet).toHaveBeenCalled();
  });

  it('kills open preview sessions once the lesson stops being a public preview', async () => {
    const { service, store, now, findPublicPreviewLesson } = previewFixture();
    findPublicPreviewLesson.mockRejectedValueOnce(new Error('not a preview'));
    await expect(service.playlist(previewToken(now), '360p')).rejects.toThrow('not a preview');
    expect(store.readText).not.toHaveBeenCalled();
    expect(store.presignGet).not.toHaveBeenCalled();
  });

  it('refuses a preview token for a video that is no longer the lesson video', async () => {
    const { service, store, now, findPublicPreviewLesson } = previewFixture();
    findPublicPreviewLesson.mockResolvedValueOnce({ id: 'lesson', videoUploadId: 'another-upload' });
    await expect(service.playlist(previewToken(now), '360p')).rejects.toThrow(/لم يعد متاحاً/);
    expect(store.presignGet).not.toHaveBeenCalled();
  });

  it('never treats a preview token as a review of an unapproved upload', async () => {
    const { service, upload, store, now } = previewFixture();
    upload.status = 'PENDING';
    await expect(service.playlist(previewToken(now), '360p')).rejects.toThrow(/لم يعد متاحاً/);
    expect(store.presignGet).not.toHaveBeenCalled();
  });

  it('issues a preview session only through the public-preview lesson check', async () => {
    const { service, prisma, findPublicPreviewLesson } = previewFixture();
    findPublicPreviewLesson.mockRejectedValueOnce(new Error('paid lesson'));
    Object.assign(prisma.lessonVideoUpload, { findFirst: vi.fn() });
    await expect(service.previewSession('paid')).rejects.toThrow('paid lesson');
    expect((prisma.lessonVideoUpload as unknown as { findFirst: ReturnType<typeof vi.fn> }).findFirst).not.toHaveBeenCalled();
  });
});
