import { describe, expect, it } from 'vitest';
import type { BootcampView } from '../courses/bootcamps.service';
import { publicBootcamp } from './public-tools';
import { riyadhTime } from './riyadh-time';

describe('Asia/Riyadh presentation of schedule dates (paid eval 2026-10-19: UTC dates were a day off for Saudi customers)', () => {
  it.each([
    // The exact failure: 22:19 UTC is already tomorrow in Riyadh.
    ['2026-11-02T22:19:16.028Z', '2026-11-03T01:19:16+03:00'],
    ['2026-11-30T22:19:16.028Z', '2026-12-01T01:19:16+03:00'],
    ['2026-11-01T12:00:00Z', '2026-11-01T15:00:00+03:00'],
    // Month and year boundaries.
    ['2026-12-31T21:00:00Z', '2027-01-01T00:00:00+03:00'],
    ['2026-12-31T20:59:59Z', '2026-12-31T23:59:59+03:00'],
    ['2028-02-28T21:30:00Z', '2028-02-29T00:30:00+03:00'], // leap day
  ])('%s -> %s', (utc, expected) => {
    expect(riyadhTime(new Date(utc))).toBe(expected);
    expect(riyadhTime(utc)).toBe(expected); // ISO strings from serialised sources behave the same
  });

  it('is null-safe and never throws on bad input', () => {
    expect(riyadhTime(null)).toBeNull();
    expect(riyadhTime(undefined)).toBeNull();
    expect(riyadhTime('not a date')).toBeNull();
    expect(riyadhTime(new Date('invalid'))).toBeNull();
  });

  it('projects local Riyadh times (with offset) and never raw UTC instants', () => {
    const view = {
      course: {
        kind: 'BOOTCAMP',
        status: 'PUBLISHED',
        deletedAt: null,
        title: 'معسكر',
        slug: 'night-start',
        shortDescription: null,
        price: 100,
        isFree: false,
        startsAt: new Date('2026-11-02T22:19:16Z'),
        endsAt: null,
        deliveryMode: 'LIVE',
      },
      enrollmentOpen: true,
      seatsLeft: 5,
    } as unknown as BootcampView;
    const projected = publicBootcamp(view);
    expect(projected?.startsAt).toBe('2026-11-03T01:19:16+03:00');
    expect(projected?.endsAt).toBeNull();
    expect(JSON.stringify(projected)).not.toMatch(/2026-11-02|Z"/);
  });
});
