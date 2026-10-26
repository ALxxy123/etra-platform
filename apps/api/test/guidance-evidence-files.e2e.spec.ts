import { verifiedMentorEligibility, MENTOR_REQUIREMENTS } from './guidance-e2e-helpers';
import type { INestApplication } from '@nestjs/common';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyTestEnv, captureOtpCodes, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import {
  accountAs,
  auth,
  paidEnrollment,
  publishPackage,
  publishTrack,
  seededAccount,
  setGuidanceEnabled,
  stubStreamPay,
} from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { GuidanceEvidenceFilesService } from '../src/modules/guidance/evidence/evidence-files.service';

/**
 * ملفات الأدلة المرفوعة على قاعدة وتطبيق حقيقيين (§18).
 *
 * ما لا تثبته الوحدة: أن الملف يُحفظ بنوعه المستنتج ويُنزَّل ببايتاته نفسها، وأنه مسودة عند
 * صاحبه حتى يدخل تسليماً ثم يثبت في القاعدة نفسها، وأن ملفاً واحداً لا يدخل تسليمين، وأن
 * سقف المسودات لا يتجاوزه رفع متزامن — ولا شيء من ذلك يعمل والمفتاح مطفأ.
 */

const describeE2E = hasTestDatabase ? describe : describe.skip;
const HOUR = 3_600_000;

type Student = { token: string; id: string; enrollmentId: string };
type FileRef = { id: string; name: string; contentType: string; size: number; sha256: string };

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('معمارية خدمة الحجز: جدول المواعيد وقيد الاستبعاد.\n'.repeat(40))]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const sha = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
const COMMIT = { type: 'GIT_COMMIT', url: 'https://github.com/student/work', commitSha: 'a1b2c3d4e5f6' };

describeE2E('ملفات الأدلة المرفوعة (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let files: GuidanceEvidenceFilesService;
  let admin = '';
  let trackId = '';
  let versionId = '';
  let milestoneId = '';
  let criteria: string[] = [];
  let packageId = '';
  let mentor = { token: '', id: '', guidanceId: '' };
  let other = { token: '', id: '' };
  let nextHour = 60;

  async function assignedStudent(name: string): Promise<Student> {
    const account = await seededAccount(app, prisma, `${name}@gf.test`, 'STUDENT', `طالب ${name}`);
    const e = await paidEnrollment(http, prisma, account.token, packageId, trackId);
    await auth(http().post(`/api/guidance/admin/enrollments/${e.enrollmentId}/assign`), admin)
      .send({ mentorId: mentor.guidanceId, replaceMentorId: null, reason: 'مؤهَّل للمسار وسعته تسمح', requirements: MENTOR_REQUIREMENTS })
      .expect(200);
    return { ...account, ...e };
  }

  /** من الدفع إلى خطة معتمدة عبر الـAPI وحده — التحدي الأساسي بالأدلة المعطاة. */
  async function activeStudent(name: string, baseline: object[] = [COMMIT]): Promise<Student> {
    const s = await assignedStudent(name);
    const start = new Date(Date.now() + nextHour++ * HOUR);
    start.setUTCMinutes(0, 0, 0);
    await auth(http().post('/api/guidance/mentor/slots'), mentor.token)
      .send({ startsAt: [start.toISOString()], minutes: 30, meetingUrl: 'https://meet.test/f' })
      .expect(201);
    const slot = await prisma.guidanceMentorSlot.findFirstOrThrow({ where: { mentorId: mentor.guidanceId, startAt: start } });
    const sessionId = unwrap<{ sessionId: string }>(
      (await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/sessions`), s.token).send({ slotId: slot.id, agenda: 'جلسة التشخيص لمراجعة التقرير' }).expect(201)).body,
    ).sessionId;
    const past = new Date(Date.now() - HOUR);
    await prisma.guidanceMentorSlot.update({ where: { id: slot.id }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await prisma.guidanceSession.update({ where: { id: sessionId }, data: { startAt: past, endAt: new Date(past.getTime() + 30 * 60_000) } });
    await auth(http().post(`/api/guidance/mentor/sessions/${sessionId}/outcome`), mentor.token)
      .send({ outcome: 'COMPLETED', summary: 'راجعنا التقرير وحدّدنا التحدي الأساسي', nextSteps: 'سلّم التحدي الأساسي' })
      .expect(200);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token).send({ evidence: baseline }).expect(201);
    const submission = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    await auth(http().post(`/api/guidance/mentor/submissions/${submission.id}/baseline-review`), mentor.token)
      .send({ startLevelKey: 'L1', scores: criteria.map((criterionId) => ({ criterionId, level: 3 })), feedback: 'بداية جيدة في بناء الواجهة، والاختبارات تحتاج عملاً' })
      .expect(200);
    const planId = unwrap<{ planId: string }>(
      (await auth(http().post(`/api/guidance/mentor/enrollments/${s.enrollmentId}/plans`), mentor.token).send({}).expect(201)).body,
    ).planId;
    await auth(http().put(`/api/guidance/mentor/plans/${planId}`), mentor.token)
      .send({ expectedRevision: 0, items: [{ milestoneId, targetWeek: 1 }], summary: 'نبني الأساس بمخرج قابل للتقييم ثم المشروع النهائي' })
      .expect(200);
    await auth(http().post(`/api/guidance/mentor/plans/${planId}/propose`), mentor.token).send({ expectedRevision: 1 }).expect(200);
    await auth(http().post(`/api/guidance/plans/${planId}/approve`), s.token).send({ expectedRevision: 2 }).expect(200);
    return s;
  }

  const upload = (s: { enrollmentId: string }, token: string, buffer: Buffer, name: string) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/evidence-files`), token).attach('file', buffer, name);
  const uploaded = async (s: Student, buffer = PDF, name = 'تصميم القاعدة.pdf') => unwrap<FileRef>((await upload(s, s.token, buffer, name).expect(201)).body);
  const download = (id: string, token: string, staff = false) =>
    auth(http().get(`/api/guidance/${staff ? 'mentor/' : ''}evidence-files/${id}`), token)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const submit = (s: Student, evidence: object[]) =>
    auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}/submissions`), s.token).send({ evidence });
  const start = (s: Student) => auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/milestones/${milestoneId}/start`), s.token);
  const row = (id: string) => prisma.guidanceEvidenceFile.findUnique({ where: { id }, select: { submissionId: true, attachedAt: true, fileName: true } });

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    stubStreamPay('sp_gf');
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    files = app.get(GuidanceEvidenceFilesService);
    const codes = await captureOtpCodes(app);
    admin = (await accountAs(http, prisma, codes, 'ADMIN', 'gf-admin@ops.test')).token;
    await setGuidanceEnabled(http, admin, true);
    ({ trackId, versionId } = await publishTrack(http, admin, 'gf-backend', ['gf-http', 'gf-sql'], 'PROGRAMMING', ['GIT_COMMIT', 'ARCHITECTURE_DOC', 'DEMO_LINK']));
    milestoneId = (await prisma.guidanceMilestone.findFirstOrThrow({ where: { versionId } })).id;
    criteria = (await prisma.guidanceRubricCriterion.findMany({ where: { rubric: { versionId } }, orderBy: { position: 'asc' } })).map((c) => c.id);
    packageId = await publishPackage(http, admin, 'gf-pro', 'PRO', 4);
    const m = await seededAccount(app, prisma, 'gf-mentor@ops.test', 'MENTOR', 'نوف مرشدة الأدلة');
    const res = await auth(http().post('/api/guidance/admin/mentors'), admin)
      .send({ userId: m.id, families: ['PROGRAMMING'], trackIds: [trackId], maxActive: 30, eligibility: verifiedMentorEligibility([trackId]) })
      .expect(201);
    mentor = { ...m, guidanceId: unwrap<{ id: string }>(res.body).id };
    other = await seededAccount(app, prisma, 'gf-other@ops.test', 'MENTOR', 'مرشد آخر');
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await app?.close();
  });

  it('الرفع: النوع من المحتوى، والاسم نظيف، والملف مسودة عند صاحبه وحده، وسقف المسودات لا يُتجاوز', async () => {
    const s = await assignedStudent('drafts');
    const intruder = await seededAccount(app, prisma, 'intruder@gf.test', 'STUDENT');

    const file = await uploaded(s);
    expect(file).toMatchObject({ name: 'تصميم القاعدة.pdf', contentType: 'application/pdf', size: PDF.length, sha256: sha(PDF) });
    // النوع من البايتات لا من الاسم ولا من ادّعاء المتصفح، والامتداد يتبع النوع.
    const png = unwrap<FileRef>((await upload(s, s.token, PNG, 'shot.pdf.exe').expect(201)).body);
    expect(png).toMatchObject({ name: 'shot pdf.png', contentType: 'image/png' });
    await upload(s, s.token, Buffer.from('<html><script>alert(1)</script></html>'), 'report.pdf').expect(400);
    await upload(s, s.token, Buffer.from('PK\u0003\u0004 archive'), 'work.zip').expect(400);
    await upload(s, s.token, Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]), 'big.pdf').expect(413);
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/evidence-files`), s.token).expect(400);

    // لصاحب الاشتراك وحده.
    await upload(s, intruder.token, PDF, 'x.pdf').expect(404);
    await upload(s, mentor.token, PDF, 'x.pdf').expect(403);
    await upload(s, admin, PDF, 'x.pdf').expect(403);

    // المسودة ينزّلها صاحبها ببايتاتها وبترويسات تمنع العرض والتخزين؛ الفريق لا يراها قبل التسليم.
    const mine = await download(file.id, s.token).expect(200);
    expect(Buffer.compare(mine.body as Buffer, PDF)).toBe(0);
    expect(mine.headers['content-type']).toContain('application/pdf');
    expect(mine.headers['content-disposition']).toContain('attachment;');
    expect(mine.headers['content-disposition']).toContain(`filename*=UTF-8''${encodeURIComponent('تصميم القاعدة.pdf')}`);
    expect(mine.headers['x-content-type-options']).toBe('nosniff');
    expect(mine.headers['cache-control']).toBe('private, no-store');
    expect(mine.headers['content-security-policy']).toContain('sandbox');
    await download(file.id, intruder.token).expect(404);
    await download(file.id, mentor.token, true).expect(404);
    await download(file.id, admin, true).expect(404);
    await download(file.id, s.token, true).expect(403);

    // الحذف لصاحب المسودة وحده.
    await auth(http().delete(`/api/guidance/evidence-files/${png.id}`), intruder.token).expect(404);
    await auth(http().delete(`/api/guidance/evidence-files/${png.id}`), s.token).expect(200);
    await auth(http().delete(`/api/guidance/evidence-files/${png.id}`), s.token).expect(404);
    await download(png.id, s.token).expect(404);

    // سقف المسودات عشرة: تسع قائمة ورفعان متزامنان — ينجح واحد.
    for (let i = 0; i < 8; i += 1) await uploaded(s, PNG, `shot-${i}.png`);
    expect(await prisma.guidanceEvidenceFile.count({ where: { enrollmentId: s.enrollmentId, submissionId: null } })).toBe(9);
    const race = await Promise.all([upload(s, s.token, PNG, 'a.png'), upload(s, s.token, PNG, 'b.png')]);
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    await upload(s, s.token, PNG, 'c.png').expect(409);
    expect(await prisma.guidanceEvidenceFile.count({ where: { enrollmentId: s.enrollmentId } })).toBe(10);

    // قبل التعيين لا رفع: لا تسليم يُنتظر.
    const waiting = await seededAccount(app, prisma, 'waiting@gf.test', 'STUDENT');
    const pending = await paidEnrollment(http, prisma, waiting.token, packageId, trackId);
    await upload(pending, waiting.token, PDF, 'x.pdf').expect(409);
  });

  it('التسليم: الملف يثبت مع تسليمه بلقطته، يراه المرشد المعيَّن والأدمن، ولا يدخل تسليمين', async () => {
    // التحدي الأساسي بملف: مسار التشخيص يقبل الملف أيضاً.
    const draft = await assignedStudent('holder');
    const stranger = await uploaded(draft);
    const s = await assignedStudent('files');
    const baselineFile = await uploaded(s, PDF, 'baseline.pdf');
    // ملف طالب آخر لا يدخل تسليمي.
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token)
      .send({ evidence: [{ type: 'ARCHITECTURE_DOC', fileId: stranger.id }] })
      .expect(422);

    const active = await activeStudent('active', [COMMIT]);
    await start(active).expect(200);
    const doc = await uploaded(active, PDF, 'تصميم القاعدة.pdf');
    const shot = await uploaded(active, PNG, 'schema.png');

    // رابط وملف معاً، أو ملف لنوع يثبته رابط، أو نوع خارج أنواع المرحلة، أو ملف غيري.
    await submit(active, [{ type: 'ARCHITECTURE_DOC', fileId: doc.id, url: 'https://docs.example.com/a' }]).expect(400);
    await submit(active, [{ type: 'DEMO_LINK', fileId: doc.id }]).expect(400);
    await submit(active, [{ type: 'DATASET', fileId: doc.id }]).expect(422);
    await submit(active, [{ type: 'ARCHITECTURE_DOC', fileId: stranger.id }]).expect(422);
    await submit(active, [{ type: 'ARCHITECTURE_DOC', fileId: doc.id }, { type: 'ARCHITECTURE_DOC', fileId: doc.id }]).expect(422);
    expect((await row(doc.id))?.submissionId).toBeNull();

    const submissionId = unwrap<{ submissionId: string }>(
      (await submit(active, [COMMIT, { type: 'ARCHITECTURE_DOC', fileId: doc.id, note: 'قيد الاستبعاد في الصفحة الثانية' }]).expect(201)).body,
    ).submissionId;
    const stored = await prisma.guidanceSubmission.findUniqueOrThrow({ where: { id: submissionId } });
    expect(stored.evidence).toEqual([
      COMMIT,
      { type: 'ARCHITECTURE_DOC', note: 'قيد الاستبعاد في الصفحة الثانية', file: { id: doc.id, name: 'تصميم القاعدة.pdf', contentType: 'application/pdf', size: PDF.length, sha256: sha(PDF) } },
    ]);
    expect(await row(doc.id)).toMatchObject({ submissionId });
    expect((await row(shot.id))?.submissionId).toBeNull();

    // بعد التسليم: المرشد المعيَّن والأدمن ينزّلانه كما رُفع؛ مرشد آخر وطالب آخر لا.
    const forMentor = await download(doc.id, mentor.token, true).expect(200);
    expect(sha(forMentor.body as Buffer)).toBe(doc.sha256);
    await download(doc.id, admin, true).expect(200);
    await download(doc.id, other.token, true).expect(404);
    await download(doc.id, s.token).expect(404);
    await download(shot.id, mentor.token, true).expect(404);
    await download(doc.id, active.token).expect(200);
    // والمرشد يراه في التسليم نفسه.
    const view = (await auth(http().get(`/api/guidance/mentor/submissions/${submissionId}`), mentor.token).expect(200)).body;
    expect(JSON.stringify(view)).toContain('تصميم القاعدة.pdf');

    // ثابت: لا حذف ولا تعديل — من الواجهة ومن القاعدة نفسها.
    await auth(http().delete(`/api/guidance/evidence-files/${doc.id}`), active.token).expect(409);
    await expect(prisma.guidanceEvidenceFile.update({ where: { id: doc.id }, data: { fileName: 'other.pdf' } })).rejects.toThrow();
    await expect(prisma.guidanceEvidenceFile.delete({ where: { id: doc.id } })).rejects.toThrow();
    // والمسودة محتواها ثابت أيضاً: لا يُستبدل ملف بعد رفعه.
    await expect(prisma.guidanceEvidenceFile.update({ where: { id: shot.id }, data: { sha256: 'x'.repeat(64) } })).rejects.toThrow();

    // ملف دخل تسليماً لا يدخل تسليماً ثانياً: بعد طلب التعديل يُرفع ملف جديد.
    await auth(http().post(`/api/guidance/mentor/submissions/${submissionId}/review`), mentor.token)
      .send({ decision: 'CHANGES_REQUESTED', scores: criteria.map((criterionId) => ({ criterionId, level: 1 })), feedback: 'وثّق قرار قيد الاستبعاد ثم أعد التسليم بنسخة محدّثة' })
      .expect(200);
    await submit(active, [COMMIT, { type: 'ARCHITECTURE_DOC', fileId: doc.id }]).expect(422);
    const second = unwrap<{ submissionId: string }>((await submit(active, [COMMIT, { type: 'ARCHITECTURE_DOC', fileId: shot.id }]).expect(201)).body);
    expect(await row(shot.id)).toMatchObject({ submissionId: second.submissionId });
    expect(await row(doc.id)).toMatchObject({ submissionId });

    // والتحدي الأساسي بملفه.
    await auth(http().post(`/api/guidance/enrollments/${s.enrollmentId}/baseline`), s.token)
      .send({ evidence: [{ type: 'ARCHITECTURE_DOC', fileId: baselineFile.id }] })
      .expect(201);
    const baseline = await prisma.guidanceSubmission.findFirstOrThrow({ where: { enrollmentId: s.enrollmentId, kind: 'BASELINE' } });
    expect(baseline.evidence).toEqual([{ type: 'ARCHITECTURE_DOC', file: { id: baselineFile.id, name: 'baseline.pdf', contentType: 'application/pdf', size: PDF.length, sha256: sha(PDF) } }]);
    expect(await row(baselineFile.id)).toMatchObject({ submissionId: baseline.id });
    await download(baselineFile.id, mentor.token, true).expect(200);
  });

  it('الحدود: مسودة لم تُسلَّم خلال يوم تُحذف، والمسلَّم يبقى، والمفتاح المطفأ يوقف المسارات والتنظيف', async () => {
    const s = await activeStudent('purge');
    await start(s).expect(200);
    const kept = await uploaded(s, PDF, 'kept.pdf');
    await submit(s, [COMMIT, { type: 'ARCHITECTURE_DOC', fileId: kept.id }]).expect(201);
    const stale = await uploaded(s, PNG, 'stale.png');
    const fresh = await uploaded(s, PNG, 'fresh.png');
    // قِدَم المسودة يُحاكى بتقديم الساعة: محتواها ثابت بمُشغّل فلا يُعدَّل تاريخها.
    expect(await files.purge(new Date(Date.now() + 23 * HOUR))).toBe(0);

    await setGuidanceEnabled(http, admin, false);
    try {
      await upload(s, s.token, PDF, 'x.pdf').expect(404);
      await download(kept.id, s.token).expect(404);
      await download(kept.id, mentor.token, true).expect(404);
      await auth(http().delete(`/api/guidance/evidence-files/${fresh.id}`), s.token).expect(404);
      await files.tick();
      expect(await row(stale.id)).not.toBeNull();
    } finally {
      await setGuidanceEnabled(http, admin, true);
    }

    // بعد يوم: المسودتان تُحذفان، والمسلَّم باقٍ.
    const drafts = await prisma.guidanceEvidenceFile.count({ where: { submissionId: null } });
    expect(await files.purge(new Date(Date.now() + 25 * HOUR))).toBe(drafts);
    expect(await row(stale.id)).toBeNull();
    expect(await row(fresh.id)).toBeNull();
    expect(await row(kept.id)).not.toBeNull();
    await download(kept.id, mentor.token, true).expect(200);
  });
});
