import { describe, expect, it } from 'vitest';
import {
  autoPreviewLessonId,
  isApprovedPreview,
  nextPreviewApproval,
  type PreviewCandidate,
} from './preview-lesson';

const lesson = (id: string, overrides: Partial<PreviewCandidate> = {}): PreviewCandidate => ({
  id,
  type: 'VIDEO',
  videoUploadId: null,
  bunnyVideoId: null,
  videoUrl: null,
  ...overrides,
});

describe('autoPreviewLessonId', () => {
  it('يختار أول درس فيديو له مقطع، بترتيب المنهج', () => {
    expect(
      autoPreviewLessonId([
        { lessons: [lesson('a', { bunnyVideoId: 'v1' }), lesson('b', { videoUrl: 'https://x' })] },
        { lessons: [lesson('c', { videoUploadId: 'u1' })] },
      ]),
    ).toBe('a');
  });

  it('يتخطّى درس الملفات ودرس الفيديو الذي لم يُرفع مقطعه', () => {
    expect(
      autoPreviewLessonId([
        { lessons: [lesson('files', { type: 'FILE' }), lesson('empty')] },
        { lessons: [lesson('pdf', { type: 'PDF' }), lesson('ok', { videoUploadId: 'u1' })] },
      ]),
    ).toBe('ok');
  });

  it('درس الملفات الذي رُفع له مقطع (CranL أو Bunny) يصلح معاينةً', () => {
    // معسكر كل دروسه «ملف» ورُفع مقطع اليوم الأول (1.90.2 يعرضه للطالب).
    expect(
      autoPreviewLessonId([
        { lessons: [lesson('day1', { type: 'FILE', videoUploadId: 'u1' })] },
        { lessons: [lesson('day2', { type: 'FILE' })] },
      ]),
    ).toBe('day1');
    expect(
      autoPreviewLessonId([{ lessons: [lesson('pdf', { type: 'PDF', bunnyVideoId: 'v1' })] }]),
    ).toBe('pdf');
  });

  it('رابط خارجي في درس ملفات لا يجعله معاينة: صفحة الدرس لا تعرضه', () => {
    expect(
      autoPreviewLessonId([
        { lessons: [lesson('files', { type: 'FILE', videoUrl: 'https://x' })] },
      ]),
    ).toBeNull();
  });

  it('الدرس النصي يصلح معاينةً', () => {
    expect(autoPreviewLessonId([{ lessons: [lesson('t', { type: 'TEXT' })] }])).toBe('t');
  });

  it('لا معاينة لمنهجٍ بلا محتوى قابل للمشاهدة', () => {
    expect(autoPreviewLessonId([])).toBeNull();
    expect(autoPreviewLessonId([{ lessons: [] }, { lessons: [lesson('empty')] }])).toBeNull();
  });
});

describe('موافقة الأدمن على علامة المرشد', () => {
  const now = new Date('2026-11-11T12:00:00Z');
  const earlier = new Date('2026-11-01T00:00:00Z');

  it('العلامة وحدها لا تفتح الدرس', () => {
    expect(isApprovedPreview({ isPreview: true, previewApprovedAt: null })).toBe(false);
    expect(isApprovedPreview({ isPreview: true, previewApprovedAt: earlier })).toBe(true);
    expect(isApprovedPreview({ isPreview: false, previewApprovedAt: earlier })).toBe(false);
  });

  it('المرشد يعلّم درساً: طلب معلَّق', () => {
    expect(nextPreviewApproval({ requested: true, isAdmin: false, now })).toBeNull();
    expect(
      nextPreviewApproval({
        requested: true,
        isAdmin: false,
        current: { isPreview: false, previewApprovedAt: null },
        now,
      }),
    ).toBeNull();
  });

  it('المرشد يحفظ درساً معلَّماً أصلاً: لا يمنح نفسه موافقة ولا يُسقط موافقة سابقة', () => {
    for (const previewApprovedAt of [null, earlier]) {
      expect(
        nextPreviewApproval({
          requested: true,
          isAdmin: false,
          current: { isPreview: true, previewApprovedAt },
          now,
        }),
      ).toBeUndefined();
    }
  });

  it('الأدمن يعلّم أو يحفظ طلباً معلَّقاً: حفظه هو الموافقة، وتاريخ موافقة سابقة يبقى', () => {
    expect(nextPreviewApproval({ requested: true, isAdmin: true, now })).toBe(now);
    expect(
      nextPreviewApproval({
        requested: true,
        isAdmin: true,
        current: { isPreview: true, previewApprovedAt: null },
        now,
      }),
    ).toBe(now);
    expect(
      nextPreviewApproval({
        requested: true,
        isAdmin: true,
        current: { isPreview: true, previewApprovedAt: earlier },
        now,
      }),
    ).toBe(earlier);
  });

  it('إزالة العلامة تُسقط الموافقة، وغياب الحقل لا يغيّر شيئاً', () => {
    expect(
      nextPreviewApproval({
        requested: false,
        isAdmin: false,
        current: { isPreview: true, previewApprovedAt: earlier },
      }),
    ).toBeNull();
    expect(nextPreviewApproval({ requested: undefined, isAdmin: true })).toBeUndefined();
  });
});
