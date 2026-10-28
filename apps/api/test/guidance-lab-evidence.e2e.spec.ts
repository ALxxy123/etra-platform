import type { INestApplication } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LAB_TEMPLATES, gradeReview } from '@etra/guidance-labs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { artifactHash } from '../src/modules/guidance-labs/lab-artifact';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, TEST_DATABASE_URL, unwrap } from './e2e-setup';
import { auth, paidEnrollment, publishPackage, publishTrack, seededAccount, setGuidanceEnabled, stubStreamPay } from './guidance-e2e-helpers';

/** Real PostgreSQL and HTTP: owned reviewed lab → fixed evidence → ordinary rubric → skill evidence. */
(hasTestDatabase ? describe : describe.skip)('reviewed lab evidence (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin: { id: string; token: string };
  let mentor: { id: string; token: string };
  let mentorId: string;
  let trackId: string;
  let otherTrackId: string;
  let milestoneId: string;
  let packageId: string;
  let criteria: string[];
  let labId: string;
  let n = 0;
  const definition = structuredClone(LAB_TEMPLATES[0]!.definition);
  const payload = { files: definition.starterFiles, links: [], notes: 'عمل اختبار يثبت الربط ولا يمثل حل الطالب.' };
  const review = {
    revision: 1, verdict: 'reviewed', feedback: 'راجعت المصدر وتحققت من معايير اللاب المطلوبة.',
    criteria: definition.rubric.map((c) => ({ id: c.id, points: c.weight, comment: 'مستوفى' })),
  };
  const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

  async function learner() {
    const user = await seededAccount(app, prisma, `lab-evidence-${++n}@etra.test`, 'STUDENT', 'طالب أدلة اللابات');
    const { enrollmentId } = await paidEnrollment(http, prisma, user.token, packageId, trackId);
    await prisma.guidanceEnrollment.update({ where: { id: enrollmentId }, data: {
      status: 'ACTIVE', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 28 * 86400_000),
    } });
    await prisma.guidanceMentorAssignment.create({ data: { enrollmentId, mentorId, assignedById: admin.id, reason: 'إسناد اختبار ربط نتيجة اللاب' } });
    // Fixture a real accepted plan and its stage; submission/review below still cross the HTTP stack.
    const milestone = await prisma.guidanceMilestone.findUniqueOrThrow({ where: { id: milestoneId } });
    const plan = await prisma.guidancePlan.create({ data: {
      enrollmentId, version: 1, startLevelKey: 'L1', createdById: mentor.id,
      summary: 'خطة تجربة ربط اللاب بالمرحلة ومراجعتها المستقلة.',
      items: { create: { milestoneId, position: 1, title: milestone.title, estimatedHours: milestone.estimatedHours, isRequired: true, targetWeek: 1 } },
    } });
    await prisma.guidancePlan.update({ where: { id: plan.id }, data: { status: 'ACTIVE', proposedAt: new Date(), approvedAt: new Date() } });
    await prisma.guidanceMilestoneProgress.create({ data: { enrollmentId, milestoneId, position: 1, status: 'IN_PROGRESS', startedAt: new Date() } });
    return { ...user, enrollmentId };
  }
  type Learner = Awaited<ReturnType<typeof learner>>;
  async function lab(s: Learner, changes: Partial<Prisma.GuidanceLabAttemptUncheckedCreateInput> = {}) {
    return prisma.guidanceLabAttempt.create({ data: {
      labId, trackId, enrollmentId: s.enrollmentId, userId: s.id, labVersion: 1,
      definition: json(definition), payload: json(payload), status: 'reviewed',
      review: json(review), score: gradeReview(definition, review).score, passed: true,
      submittedAt: new Date(), reviewedAt: new Date(), reviewedById: mentor.id,
      artifactHash: artifactHash({ userId: s.id, labVersion: 1, definition, payload }), ...changes,
    } });
  }
  const submit = (s: Learner, id: string, extra: object = {}) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}/submissions`), s.token)
      .send({ evidence: [{ type: 'LAB_RESULT', guidanceLabAttemptId: id, ...extra }] });

  beforeAll(async () => {
    if (!/\/etra_test(?:\?|$)/.test(TEST_DATABASE_URL!)) throw new Error('Requires dedicated etra_test database.');
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_lab_evidence');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'lab-evidence-admin@etra.test', 'ADMIN', 'إدارة الأدلة');
    mentor = await seededAccount(app, prisma, 'lab-evidence-mentor@etra.test', 'MENTOR', 'مرشد الأدلة');
    await setGuidanceEnabled(http, admin.token, true);
    const track = await publishTrack(http, admin.token, 'lab-evidence', ['lab-evidence-http', 'lab-evidence-sql'], 'PROGRAMMING', ['LAB_RESULT']);
    trackId = track.trackId;
    milestoneId = (await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId: track.versionId } })).id;
    criteria = (await prisma.guidanceRubricCriterion.findMany({ where: { rubric: { versionId: track.versionId } } })).map((c) => c.id);
    otherTrackId = (await prisma.guidanceTrack.create({ data: { slug: 'lab-evidence-other', title: 'مسار آخر', family: 'PROGRAMMING' } })).id;
    packageId = await publishPackage(http, admin.token, 'lab-evidence-pro', 'PRO', 4);
    mentorId = (await prisma.guidanceMentor.create({ data: { userId: mentor.id, families: ['PROGRAMMING'], maxActive: 30, createdById: admin.id } })).id;
    labId = (await prisma.guidanceLabDefinition.create({ data: {
      trackId, createdById: mentor.id, title: definition.title, family: definition.family, kind: definition.kind,
      draft: json(definition), published: json(definition), version: 1, publishedAt: new Date(),
    } })).id;
  }, 300_000);
  afterAll(async () => { vi.unstubAllGlobals(); await app?.close(); });

  it('stores the reviewed source snapshot; only a later valid rubric review passes the stage and records skills', async () => {
    const s = await learner();
    const a = await lab(s);
    const response = await submit(s, a.id).expect(201);
    const { submissionId } = unwrap<{ submissionId: string }>(response.body);
    const submission = await prisma.guidanceSubmission.findUniqueOrThrow({ where: { id: submissionId } });
    const snapshot = [{ type: 'LAB_RESULT', lab: {
      attemptId: a.id, labId, enrollmentId: s.enrollmentId, labVersion: 1, title: definition.title,
      artifactHash: a.artifactHash, score: 100, reviewedAt: a.reviewedAt!.toISOString(), reviewedById: mentor.id, review,
    } }];
    expect(submission.evidence).toEqual(snapshot);
    expect(await prisma.guidanceSkillEvidence.count({ where: { enrollmentId: s.enrollmentId } })).toBe(0);
    expect((await prisma.guidanceMilestoneProgress.findUniqueOrThrow({ where: { enrollmentId_milestoneId: { enrollmentId: s.enrollmentId, milestoneId } } })).status).toBe('SUBMITTED');
    // Later publication never rewrites the attempt nor the evidence already attached.
    await prisma.guidanceLabDefinition.update({ where: { id: labId }, data: { version: 2, published: json({ ...definition, title: 'نسخة لاب لاحقة' }) } });
    expect((await prisma.guidanceSubmission.findUniqueOrThrow({ where: { id: submissionId } })).evidence).toEqual(snapshot);
    await expect(prisma.guidanceSubmission.update({ where: { id: submissionId }, data: { evidence: json([{ type: 'LAB_RESULT', url: 'https://example.com/forged' }]) } })).rejects.toThrow();
    await auth(http().post(`/api/guidance/mentor/submissions/${submissionId}/start-review`), mentor.token).send({}).expect(200);
    await auth(http().post(`/api/guidance/mentor/submissions/${submissionId}/review`), mentor.token).send({
      decision: 'PASSED', scores: criteria.map((criterionId) => ({ criterionId, level: 4 })),
      feedback: 'راجعت متطلبات المرحلة والأدلة المرتبطة بها واستوفت كل المعايير.',
    }).expect(200);
    expect(await prisma.guidanceSkillEvidence.count({ where: { enrollmentId: s.enrollmentId, submissionId } })).toBe(2);
  });

  it('rejects another owner, another enrollment/track, pending/failed or tampered source and client-supplied scores without consuming a stage attempt', async () => {
    const s = await learner(), other = await learner();
    const sources = [
      await lab(other),
      await lab(s, { enrollmentId: other.enrollmentId }),
      await lab(s, { trackId: otherTrackId }),
      await lab(s, { enrollmentId: null }),
      await lab(s, { status: 'submitted', passed: null, review: Prisma.DbNull, reviewedAt: null, reviewedById: null, score: null }),
      await lab(s, { passed: false }),
      await lab(s, { artifactHash: '0'.repeat(64) }),
    ];
    for (const source of sources) await submit(s, source.id).expect(422);
    const valid = await lab(s);
    await submit(s, valid.id, { score: 100, passed: true }).expect(400);
    const progress = await prisma.guidanceMilestoneProgress.findUniqueOrThrow({ where: { enrollmentId_milestoneId: { enrollmentId: s.enrollmentId, milestoneId } } });
    expect(progress).toMatchObject({ status: 'IN_PROGRESS', attemptsUsed: 0 });
    expect(await prisma.guidanceSubmission.count({ where: { enrollmentId: s.enrollmentId } })).toBe(0);
    expect(await prisma.guidanceSkillEvidence.count({ where: { enrollmentId: s.enrollmentId } })).toBe(0);
  });
});
