import { describe, expect, it } from 'vitest';
import { reviewSlaSnapshot } from './review-sla';

describe('review SLA snapshot', () => {
  const submitted = new Date('2026-10-08T20:00:00+03:00');
  it('leaves unconfigured review deadlines explicit without inventing service promises', () => {
    expect(reviewSlaSnapshot(new Map(), submitted)).toEqual({ reviewDueAt: null, reviewSlaSnapshot: { configured: false } });
    expect(reviewSlaSnapshot(new Map([['guidance.reviews.responseHours', 0]]), submitted).reviewDueAt).toBeNull();
  });
  it('captures administrator hours, business calendar and holidays at submission', () => {
    const settings = new Map<string, unknown>([
      ['guidance.reviews.responseHours', 2],
      ['guidance.sla.calendar', { days: [5, 6], startHour: 18, endHour: 22 }],
      ['guidance.sla.holidays', '2026-10-09'],
    ]);
    const result = reviewSlaSnapshot(settings, submitted);
    expect(result.reviewDueAt).toEqual(new Date('2026-10-10T20:00:00+03:00'));
    settings.set('guidance.reviews.responseHours', 100);
    expect(result.reviewSlaSnapshot).toMatchObject({ configured: true, hours: 2, calendar: { days: [5, 6], holidays: ['2026-10-09'] } });
  });
});
