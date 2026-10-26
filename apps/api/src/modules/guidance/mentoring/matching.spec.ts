import { describe, expect, it } from 'vitest';
import { evaluateMentor, rankMentors, type MentorForMatch } from './matching';

const ctx = { trackId: 'track-backend', family: 'PROGRAMMING' as const, studentUserId: 'student' };

const mentor = (over: Partial<MentorForMatch> = {}): MentorForMatch => ({
  id: 'm1',
  userId: 'u1',
  fullName: 'أحمد',
  status: 'ACTIVE',
  families: ['PROGRAMMING'],
  trackIds: [],
  maxActive: 5,
  active: 0,
  ...over,
});

describe('evaluateMentor — شروط الأهلية', () => {
  it('مؤهَّل: مجال المسار وسعة ونشط', () => {
    const m = evaluateMentor(ctx, mentor());
    expect(m.eligible).toBe(true);
    expect(m.reasons).toContain('يرشد في مجال البرمجة');
  });

  it.each([
    [{ status: 'PAUSED' as const }, 'موقوف عن استقبال طلاب جدد'],
    [{ families: ['DATA_ANALYTICS' as const] }, 'لا يرشد في مجال البرمجة'],
    [{ active: 5 }, 'سعته ممتلئة (٥ من ٥)'],
    [{ userId: 'student' }, 'تعارض مصالح: هو الطالب نفسه'],
  ])('%o ⇒ غير مؤهَّل', (over, blocker) => {
    const m = evaluateMentor(ctx, mentor(over));
    expect(m.eligible).toBe(false);
    expect(m.blockers).toContain(blocker);
  });
});

describe('rankMentors', () => {
  it('التخصص الدقيق يسبق، ثم الأخفّ حملاً، وغير المؤهَّل آخراً مهما علت درجته', () => {
    const ranked = rankMentors(ctx, [
      mentor({ id: 'busy', fullName: 'ب', active: 3 }),
      mentor({ id: 'exact', fullName: 'ج', trackIds: ['track-backend'], active: 4 }),
      mentor({ id: 'light', fullName: 'د', active: 0 }),
      mentor({ id: 'full', fullName: 'ه', trackIds: ['track-backend'], active: 5 }),
    ]);
    expect(ranked.map((m) => m.mentorId)).toEqual(['exact', 'light', 'busy', 'full']);
    expect(ranked[0]!.reasons).toContain('مؤهَّل لهذا المسار تحديداً');
  });

  it('لا نسبة توافق في الأسباب', () => {
    const [m] = rankMentors(ctx, [mentor({ trackIds: ['track-backend'] })]);
    expect(m!.reasons.join(' ')).not.toMatch(/[%٪]/);
  });
});
