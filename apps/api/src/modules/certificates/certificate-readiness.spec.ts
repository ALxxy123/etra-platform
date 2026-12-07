import { describe, expect, it } from 'vitest';
import {
  evaluateReadiness,
  type ReadinessInput,
  type WorkInput,
} from './certificate-readiness';

const NOW = new Date('2026-12-07T12:00:00Z');
const PAST = new Date('2026-11-20T12:00:00Z');
const FUTURE = new Date('2026-12-20T12:00:00Z');

function session(
  id: string,
  attended: boolean,
  overrides: Partial<ReadinessInput['sessions'][number]> = {},
) {
  return {
    id,
    title: `جلسة ${id}`,
    startAt: new Date('2026-11-10T12:00:00Z'),
    endAt: new Date('2026-11-10T14:00:00Z'),
    status: 'SCHEDULED' as const,
    attended,
    ...overrides,
  };
}

function project(submission: WorkInput['submission'], isRequired = true): WorkInput {
  return {
    id: 'p1',
    title: 'المشروع النهائي',
    kind: 'PROJECT',
    isRequired,
    maxScore: 100,
    dueAt: null,
    submission,
  };
}

function homework(id: string, submission: WorkInput['submission'], isRequired = true): WorkInput {
  return {
    id,
    title: `واجب ${id}`,
    kind: 'HOMEWORK',
    isRequired,
    maxScore: 10,
    dueAt: null,
    submission,
  };
}

function sub(
  status: NonNullable<WorkInput['submission']>['status'],
  extra: Partial<NonNullable<WorkInput['submission']>> = {},
): NonNullable<WorkInput['submission']> {
  return {
    status,
    score: null,
    certificatePassed: null,
    reviewedById: null,
    submittedAt: PAST,
    reviewedAt: null,
    feedback: null,
    ...extra,
  };
}

const PASSED = sub('GRADED', { score: 90, certificatePassed: true, reviewedById: 'mentor-1' });

function input(overrides: Partial<ReadinessInput> = {}): ReadinessInput {
  return {
    now: NOW,
    course: {
      kind: 'BOOTCAMP',
      deliveryMode: 'LIVE',
      endsAt: PAST,
      hasCertificate: true,
      isFree: false,
      price: 1500,
    },
    enrollment: {
      status: 'ACTIVE',
      expiresAt: null,
      certificateManualPending: false,
      certificateNameConfirmedAt: PAST,
    },
    paid: true,
    grantActive: false,
    certificate: null,
    sessions: [session('1', true), session('2', true)],
    lessons: { total: 10, completed: 1 },
    work: [homework('h1', sub('SUBMITTED')), project(PASSED)],
    feedbackSubmitted: true,
    ...overrides,
  };
}

const check = (r: ReturnType<typeof evaluateReadiness>, key: string) =>
  r.checks.find((c) => c.key === key);

describe('evaluateReadiness', () => {
  it('is READY when every condition holds (live bootcamp ignores lessons)', () => {
    const r = evaluateReadiness(input());
    expect(r.status).toBe('READY');
    expect(r.manualIssuable).toBe(true);
    expect(r.autoIssuable).toBe(true);
    expect(check(r, 'LESSONS')?.state).toBe('SKIP');
  });

  it('names the project the mentor returned and puts the next step on the student', () => {
    // الحالة الواقعية: الطالبة تقول «خلّصت كل شيء» والمرشد أعاد مشروعها.
    const r = evaluateReadiness(
      input({
        sessions: [session('1', true), session('2', false), session('3', true)],
        work: [
          homework('h1', sub('SUBMITTED')),
          project(sub('RETURNED', { certificatePassed: false, feedback: 'أضف رابط العرض' })),
        ],
      }),
    );
    expect(r.status).toBe('BLOCKED');
    expect(r.manualIssuable).toBe(false);
    expect(r.waitingOn).toEqual(['STUDENT']);
    expect(check(r, 'REQUIRED_WORK')?.state).toBe('FAIL');
    const item = r.work.find((w) => w.id === 'p1')!;
    expect(item.state).toBe('RETURNED');
    expect(item.owner).toBe('STUDENT');
    expect(item.note).toContain('أضف رابط العرض');
    expect(r.headline).toContain('المشروع النهائي');
    expect(r.counts).toMatchObject({ sessionsAttended: 2, sessionsElapsed: 3 });
  });

  it('puts a submitted-but-ungraded project on the mentor', () => {
    const r = evaluateReadiness(input({ work: [project(sub('SUBMITTED'))] }));
    expect(r.status).toBe('BLOCKED');
    expect(check(r, 'REQUIRED_WORK')?.state).toBe('PASS');
    expect(check(r, 'FINAL_PROJECT')).toMatchObject({ state: 'FAIL', owner: 'MENTOR' });
    expect(r.waitingOn).toEqual(['MENTOR']);
  });

  it('treats REVIEWED and GRADED-without-pass as mentor work', () => {
    for (const s of [
      sub('REVIEWED', { reviewedById: 'm' }),
      sub('GRADED', { reviewedById: 'm', certificatePassed: false }),
      sub('GRADED', { certificatePassed: true, reviewedById: null }),
    ]) {
      const r = evaluateReadiness(input({ work: [project(s)] }));
      expect(r.status).toBe('BLOCKED');
      expect(r.work[0]!.owner).toBe('MENTOR');
    }
  });

  it('requires every project in a live bootcamp, even one not marked required', () => {
    const r = evaluateReadiness(input({ work: [project(null, false)] }));
    expect(r.status).toBe('BLOCKED');
    expect(r.work[0]).toMatchObject({ blocking: true, owner: 'STUDENT', state: 'MISSING' });
  });

  it('blocks a live bootcamp with no final project and blames the setup, not the student', () => {
    const r = evaluateReadiness(input({ work: [homework('h1', sub('SUBMITTED'))] }));
    expect(check(r, 'FINAL_PROJECT')).toMatchObject({ state: 'FAIL', owner: 'ADMIN' });
    expect(r.waitingOn).toEqual(['ADMIN']);
  });

  it('ignores optional homework', () => {
    const r = evaluateReadiness(
      input({ work: [homework('h9', null, false), project(PASSED)] }),
    );
    expect(r.status).toBe('READY');
    expect(r.work[0]).toMatchObject({ countsForCertificate: false, blocking: false });
  });

  it('counts a draft (PENDING) required submission as not submitted', () => {
    const r = evaluateReadiness(input({ work: [homework('h1', sub('PENDING')), project(PASSED)] }));
    expect(r.work[0]).toMatchObject({ state: 'DRAFT', blocking: true, owner: 'STUDENT' });
  });

  it('is MANUAL_OK when only attendance is short — the issue button bypasses it', () => {
    const r = evaluateReadiness(
      input({ sessions: [session('1', true), session('2', false)] }),
    );
    expect(r.status).toBe('MANUAL_OK');
    expect(r.manualIssuable).toBe(true);
    expect(r.autoIssuable).toBe(false);
    expect(check(r, 'ATTENDANCE')?.state).toBe('FAIL');
    expect(check(r, 'ATTENDANCE')?.detail).toContain('جلسة 2');
  });

  it('waits for an unfinished session or bootcamp end without failing', () => {
    const r = evaluateReadiness(
      input({
        course: { ...input().course, endsAt: FUTURE },
        sessions: [session('1', true), session('2', false, { endAt: FUTURE })],
      }),
    );
    expect(check(r, 'BOOTCAMP_ENDED')?.state).toBe('WAIT');
    expect(check(r, 'ATTENDANCE')?.state).toBe('WAIT');
    expect(r.sessions[1]!.state).toBe('UPCOMING');
    expect(r.status).toBe('MANUAL_OK');
  });

  it('skips cancelled sessions and flags NO_SHOW sessions', () => {
    const r = evaluateReadiness(
      input({
        sessions: [
          session('1', true),
          session('2', false, { status: 'CANCELLED' }),
          session('3', true, { status: 'NO_SHOW' }),
        ],
      }),
    );
    expect(r.sessions.map((s) => s.state)).toEqual(['ATTENDED', 'CANCELLED', 'INVALID_STATUS']);
    expect(check(r, 'ATTENDANCE')?.state).toBe('FAIL');
  });

  it('checks lessons for recorded bootcamps', () => {
    const r = evaluateReadiness(
      input({
        course: { ...input().course, deliveryMode: 'RECORDED' },
        work: [homework('h1', sub('SUBMITTED'))],
        lessons: { total: 4, completed: 3 },
      }),
    );
    expect(check(r, 'LESSONS')).toMatchObject({ state: 'FAIL', owner: 'STUDENT' });
    expect(check(r, 'ATTENDANCE')).toBeUndefined();
    expect(r.status).toBe('MANUAL_OK');
  });

  it('accepts an access grant instead of a payment', () => {
    const r = evaluateReadiness(input({ paid: false, grantActive: true }));
    expect(check(r, 'FUNDING')?.state).toBe('PASS');
  });

  it('blocks an unpaid student on a paid bootcamp and hands it to admin', () => {
    const r = evaluateReadiness(input({ paid: false }));
    expect(r.status).toBe('BLOCKED');
    expect(check(r, 'FUNDING')?.owner).toBe('ADMIN');
  });

  it('blocks revoked or expired enrollments, but not a completed one past expiry', () => {
    expect(
      evaluateReadiness(input({ enrollment: { ...input().enrollment, status: 'CANCELLED' } })).status,
    ).toBe('BLOCKED');
    expect(
      evaluateReadiness(input({ enrollment: { ...input().enrollment, expiresAt: PAST } })).status,
    ).toBe('BLOCKED');
    expect(
      evaluateReadiness(
        input({ enrollment: { ...input().enrollment, status: 'COMPLETED', expiresAt: PAST } }),
      ).status,
    ).toBe('READY');
  });

  it('blocks when the bootcamp has no certificate', () => {
    const r = evaluateReadiness(input({ course: { ...input().course, hasCertificate: false } }));
    expect(r.status).toBe('BLOCKED');
    expect(r.waitingOn).toEqual(['ADMIN']);
  });

  it('waits on the student to confirm the printed name', () => {
    const r = evaluateReadiness(
      input({ enrollment: { ...input().enrollment, certificateNameConfirmedAt: null } }),
    );
    expect(r.status).toBe('AWAITING_NAME');
    expect(r.waitingOn).toEqual(['STUDENT']);
  });

  it('reports a manual issuance pending the name as awaiting the student', () => {
    const r = evaluateReadiness(
      input({
        sessions: [session('1', false)],
        enrollment: {
          ...input().enrollment,
          certificateNameConfirmedAt: null,
          certificateManualPending: true,
        },
      }),
    );
    expect(r.status).toBe('AWAITING_NAME');
    expect(r.headline).toContain('أصدرتها الإدارة');
  });

  it('does not let the survey block admin issuance', () => {
    const r = evaluateReadiness(input({ feedbackSubmitted: false }));
    expect(r.status).toBe('READY');
    expect(check(r, 'FEEDBACK')).toMatchObject({ state: 'WAIT', scope: 'CLAIM_ONLY' });
  });

  it('reports issued and revoked certificates without next steps', () => {
    const issued = evaluateReadiness(
      input({ certificate: { status: 'ISSUED' }, work: [project(sub('SUBMITTED'))] }),
    );
    expect(issued.status).toBe('ISSUED');
    expect(issued.nextSteps).toEqual([]);
    expect(issued.manualIssuable).toBe(false);
    expect(evaluateReadiness(input({ certificate: { status: 'REVOKED' } })).status).toBe('REVOKED');
  });

  it('lists blockers from several owners', () => {
    const r = evaluateReadiness(
      input({
        paid: false,
        work: [homework('h1', null), project(sub('SUBMITTED'))],
      }),
    );
    expect(new Set(r.waitingOn)).toEqual(new Set(['ADMIN', 'STUDENT', 'MENTOR']));
    expect(r.counts).toMatchObject({ requiredTotal: 2, requiredDone: 1, projectsPassed: 0 });
  });
});
