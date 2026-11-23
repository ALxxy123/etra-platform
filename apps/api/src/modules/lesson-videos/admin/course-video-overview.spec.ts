import { describe, expect, it } from 'vitest';
import {
  buildCourseVideoOverview,
  type OverviewLesson,
  type OverviewUpload,
} from './course-video-overview';

const ADMIN = { id: 'admin-1', fullName: 'مدير', email: 'a@etra.sa', role: 'ADMIN' };
const MENTOR = { id: 'mentor-1', fullName: '  ', email: 'm@etra.sa', role: 'MENTOR' };

function lesson(overrides: Partial<OverviewLesson>): OverviewLesson {
  return {
    id: 'l',
    title: 'درس',
    type: 'VIDEO',
    order: 0,
    videoUrl: null,
    bunnyVideoId: null,
    videoUploadId: null,
    ...overrides,
  };
}

function upload(overrides: Partial<OverviewUpload>): OverviewUpload {
  return {
    id: 'u',
    lessonId: 'l',
    provider: 'CRANL',
    fileName: 'f.mp4',
    status: 'PENDING',
    bunnyVideoId: null,
    sizeMb: 10,
    processingStatus: 'READY',
    processingProgress: null,
    reviewedAt: null,
    createdAt: new Date('2026-11-01'),
    uploadedBy: MENTOR,
    ...overrides,
  };
}

describe('buildCourseVideoOverview', () => {
  it('يصنّف مصدر كل درس ويعدّ الناقص منها', () => {
    const { modules, summary } = buildCourseVideoOverview(
      [
        {
          id: 'm1',
          title: 'الأسبوع الأول',
          order: 0,
          lessons: [
            lesson({ id: 'l1', videoUploadId: 'u1' }),
            lesson({ id: 'l2', videoUrl: 'https://youtu.be/x' }),
            lesson({ id: 'l3' }),
            lesson({ id: 'l4', type: 'TEXT' }),
            lesson({ id: 'l5', bunnyVideoId: 'b1' }),
          ],
        },
      ],
      [
        upload({ id: 'u1', lessonId: 'l1', status: 'APPROVED', uploadedBy: ADMIN }),
        upload({
          id: 'u5',
          lessonId: 'l5',
          provider: 'BUNNY',
          bunnyVideoId: 'b1',
          status: 'APPROVED',
        }),
      ],
    );

    const [l1, l2, l3, l4, l5] = modules[0]!.lessons;
    expect(l1).toMatchObject({
      source: 'UPLOAD',
      current: { byAdmin: true, uploadedBy: { name: 'مدير' } },
    });
    expect(l2).toMatchObject({ source: 'LINK', hasLink: true, current: null });
    expect(l3).toMatchObject({ source: 'NONE' });
    expect(l4).toMatchObject({ source: 'NONE' });
    // الاسم الفارغ يُستبدل بالبريد — لا «رفعه» بلا اسم.
    expect(l5).toMatchObject({
      source: 'UPLOAD',
      current: { byAdmin: false, uploadedBy: { name: 'm@etra.sa' } },
    });
    // درس النص بلا مقطع ليس «ناقصاً».
    expect(summary).toEqual({
      lessons: 5,
      videoLessons: 4,
      withVideo: 3,
      missing: 1,
      awaitingReview: 0,
    });
  });

  it('يعدّ رفعات المرشد المكتملة وحدها بانتظار المراجعة', () => {
    const { modules, summary } = buildCourseVideoOverview(
      [{ id: 'm1', title: 'م', order: 0, lessons: [lesson({ id: 'l1' })] }],
      [
        upload({ id: 'ready', createdAt: new Date('2026-11-02') }),
        upload({ id: 'uploading', processingStatus: 'UPLOADING' }),
        upload({
          id: 'bunny-unconfirmed',
          provider: 'BUNNY',
          sizeMb: null,
          processingStatus: null,
        }),
        upload({ id: 'admin-processing', processingStatus: 'PROCESSING', uploadedBy: ADMIN }),
      ].map((u) => ({ ...u, lessonId: 'l1' })),
    );

    expect(summary.awaitingReview).toBe(1);
    const pending = modules[0]!.lessons[0]!.pending;
    // الأحدث أولاً.
    expect(pending[0]).toMatchObject({ uploadId: 'ready', complete: true, byAdmin: false });
    expect(pending.find((p) => p.uploadId === 'uploading')?.complete).toBe(false);
    expect(pending.find((p) => p.uploadId === 'bunny-unconfirmed')?.complete).toBe(false);
    expect(pending.find((p) => p.uploadId === 'admin-processing')).toMatchObject({
      byAdmin: true,
      complete: true,
    });
  });

  it('رفعة منتظرة لدرسٍ آخر لا تُنسب لهذا الدرس', () => {
    const { modules } = buildCourseVideoOverview(
      [{ id: 'm1', title: 'م', order: 0, lessons: [lesson({ id: 'l1' })] }],
      [upload({ id: 'x', lessonId: 'other' })],
    );
    expect(modules[0]!.lessons[0]!.pending).toEqual([]);
  });
});
