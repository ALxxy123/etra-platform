import { describe, expect, it } from 'vitest';
import {
  lessonVideoSource,
  lessonVideoUrlProblem,
  youtubeVideoId,
} from '../lesson-video-url.js';

/** روابط حقيقية حُفظت في دروس معسكر الوكلاء الذكيين (2026-11-01). */
const DRIVE_SHARE =
  'https://drive.google.com/file/d/1vorvQtcTNe6RYul_0E0bEk18Z0gC70Af/view?usp=sharing';

describe('youtubeVideoId', () => {
  it('يقرأ الصيغ المعروفة', () => {
    expect(youtubeVideoId('https://www.youtube.com/watch?v=x9MH1-uPnpI')).toBe('x9MH1-uPnpI');
    expect(youtubeVideoId('https://youtu.be/Y1EHRVPcg4U')).toBe('Y1EHRVPcg4U');
    expect(youtubeVideoId('https://youtube.com/shorts/x9MH1-uPnpI')).toBe('x9MH1-uPnpI');
    expect(youtubeVideoId('https://m.youtube.com/embed/x9MH1-uPnpI')).toBe('x9MH1-uPnpI');
  });

  it('يرفض النطاقات المزيّفة والمعرّفات غير الآمنة', () => {
    expect(youtubeVideoId('https://youtube.com.evil.example/watch?v=x9MH1-uPnpI')).toBeNull();
    expect(youtubeVideoId('https://youtu.be/"><script>')).toBeNull();
    expect(youtubeVideoId('ليس رابطاً')).toBeNull();
  });
});

describe('lessonVideoSource', () => {
  it('درس بلا رابط ليس مشكلة', () => {
    expect(lessonVideoSource(undefined)).toBeNull();
    expect(lessonVideoSource('   ')).toBeNull();
    expect(lessonVideoUrlProblem(null)).toBeNull();
  });

  it('YouTube وملفات الفيديو المباشرة مقبولة', () => {
    expect(lessonVideoSource('https://youtu.be/Y1EHRVPcg4U')).toEqual({
      kind: 'youtube',
      videoId: 'Y1EHRVPcg4U',
    });
    expect(lessonVideoSource('https://files.etra.sa/lesson.mp4')).toEqual({ kind: 'file' });
    expect(lessonVideoSource('https://cdn.example/a/b.WEBM?token=1')).toEqual({ kind: 'file' });
  });

  it('رابط مشاركة Google Drive مرفوض — كان يُعرض شاشةً سوداء', () => {
    expect(lessonVideoSource(DRIVE_SHARE)).toEqual({
      kind: 'unsupported',
      reason: 'google-drive',
    });
    expect(lessonVideoUrlProblem(DRIVE_SHARE)).toContain('Google Drive');
  });

  it('صفحة ويب عادية أو ملف بلا https مرفوضان', () => {
    expect(lessonVideoSource('https://vimeo.com/123456')).toEqual({
      kind: 'unsupported',
      reason: 'not-a-video',
    });
    expect(lessonVideoSource('http://files.example/lesson.mp4')).toEqual({
      kind: 'unsupported',
      reason: 'not-a-video',
    });
    expect(lessonVideoUrlProblem('https://vimeo.com/123456')).toBeTruthy();
  });
});
