import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import { auth, publishTrack, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';
import type { PrismaService } from '../src/database/prisma/prisma.service';

const suite = hasTestDatabase ? describe : describe.skip;

suite('editable domains and version-scoped assessment authoring (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let http: () => request.Agent;
  let admin = { id: '', token: '' };
  let mentor = { id: '', token: '' };
  let student = { id: '', token: '' };
  let mentorProfileId = '';
  let trackId = '';
  let publishedId = '';
  let versionId = '';
  let otherTrackId = '';
  let otherVersionId = '';
  let skills: [string, string];
  let questionId = '';
  const question = (skillId: string) => ({ kind: 'KNOWLEDGE', skillId, difficulty: 2, variantGroup: 'scoped-knowledge', prompt: 'سؤال خاص بإصدار المسار حول قيد التزامن؟', options: [{ key: 'a', text: 'قيد في قاعدة البيانات', correct: true }, { key: 'b', text: 'تجاهل التزامن', correct: false }] });
  const bank = (id: string) => `/api/guidance/content-versions/${id}/questions`;

  beforeAll(async () => {
    applyTestEnv();
    resetTestSchema();
    ({ app, prisma } = await createTestApp());
    http = () => request(app.getHttpServer());
    admin = await seededAccount(app, prisma, 'content-admin@test.invalid', 'ADMIN');
    mentor = await seededAccount(app, prisma, 'content-mentor@test.invalid', 'MENTOR');
    student = await seededAccount(app, prisma, 'content-student@test.invalid', 'STUDENT');
    await setGuidanceEnabled(http, admin.token, true);
    ({ trackId, versionId: publishedId, skillIds: skills } = await publishTrack(http, admin.token, 'content-backend', ['content-http', 'content-api']));
    ({ trackId: otherTrackId, versionId: otherVersionId } = await publishTrack(http, admin.token, 'content-data', ['content-sql', 'content-python']));
    const profile = await auth(http().post('/api/guidance/admin/mentors'), admin.token).send({ userId: mentor.id, families: [], trackIds: [trackId], maxActive: 3 }).expect(201);
    mentorProfileId = unwrap<{ id: string }>(profile.body).id;
    versionId = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/admin/tracks/${trackId}/versions`), admin.token).expect(201)).body).id;
  }, 300_000);

  afterAll(async () => { await app?.close(); });

  it('edits taxonomy as data, audits it, and cannot archive a domain used by a track', async () => {
    const domain = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/domains'), admin.token).send({ slug: 'product-engineering', name: 'هندسة المنتجات الرقمية' }).expect(201)).body);
    await auth(http().patch(`/api/guidance/admin/tracks/${trackId}`), admin.token).send({ domainId: domain.id }).expect(200);
    await auth(http().patch(`/api/guidance/admin/domains/${domain.id}`), admin.token).send({ name: 'هندسة البرمجيات والمنتجات' }).expect(200);
    const track = unwrap<{ domain: { name: string } }>((await auth(http().get(`/api/guidance/admin/tracks/${trackId}`), admin.token).expect(200)).body);
    expect(track.domain.name).toBe('هندسة البرمجيات والمنتجات');
    await auth(http().post(`/api/guidance/admin/domains/${domain.id}/archive`), admin.token).send({ reason: 'يجب رفض إخفاء تصنيف مسار قائم' }).expect(409);
    expect(await prisma.guidanceAudit.count({ where: { entityId: domain.id, action: 'catalog.domain.update' } })).toBe(1);
  });

  it('authors only assigned editable versions and cannot touch global or other-track questions', async () => {
    await auth(http().get(bank(otherVersionId)), mentor.token).expect(404);
    await auth(http().post(bank(publishedId)), mentor.token).send(question(skills[0])).expect(409);
    await auth(http().post(bank(versionId)), student.token).send(question(skills[0])).expect(403);
    await auth(http().post(bank(versionId)), mentor.token).send({ ...question(skills[0]), skillId: (await prisma.guidanceTrackSkill.findFirstOrThrow({ where: { versionId: otherVersionId } })).skillId }).expect(422);
    const created = await auth(http().post(bank(versionId)), mentor.token).send(question(skills[0])).expect(201);
    questionId = unwrap<{ id: string }>(created.body).id;
    const global = unwrap<{ id: string }>((await auth(http().post('/api/guidance/admin/questions'), admin.token).send({ ...question(skills[1]), variantGroup: 'legacy-global' }).expect(201)).body);
    await auth(http().put(`${bank(versionId)}/${global.id}`), mentor.token).send(question(skills[0])).expect(404);
    await auth(http().put(`/api/guidance/admin/questions/${questionId}`), admin.token).send(question(skills[0])).expect(404);
    await auth(http().post(`${bank(versionId)}/${global.id}/archive`), mentor.token).send({ reason: 'لا يمكن للمؤلف أرشفة البنك العام' }).expect(404);
    expect(await prisma.guidanceAudit.count({ where: { entityId: questionId, action: 'assessment.version-question.create', actorId: mentor.id } })).toBe(1);
    const ownTracks = unwrap<{ id: string }[]>((await auth(http().get('/api/guidance/mentor/content/tracks'), mentor.token).expect(200)).body);
    expect(ownTracks.map((track) => track.id)).toEqual([trackId]);
    await auth(http().get(`/api/guidance/mentor/content/versions/${otherVersionId}`), mentor.token).expect(404);
  });

  it('selects only global or exact-version questions, hides answers, and freezes published questions', async () => {
    // Same skill deliberately appears in a different version: skill identity must
    // never grant access to that version's reference question or answer.
    await prisma.guidanceTrackSkill.create({ data: { versionId: otherVersionId, skillId: skills[0], targetLevel: 3, position: 99 } });
    const foreign = await prisma.guidanceQuestion.create({ data: { ...question(skills[0]), trackVersionId: otherVersionId, variantGroup: 'foreign-track-question' } });
    await auth(http().post(`/api/guidance/mentor/content/versions/${versionId}/submit`), mentor.token).send({}).expect(201);
    for (const action of ['APPROVE', 'PUBLISH']) await auth(http().post(`/api/guidance/admin/versions/${versionId}/transition`), admin.token).send({ action }).expect(200);
    await auth(http().put(`${bank(versionId)}/${questionId}`), mentor.token).send({ ...question(skills[0]), prompt: 'تعديل غير مسموح على سؤال منشور' }).expect(409);
    await auth(http().post(`${bank(versionId)}/${questionId}/archive`), admin.token).send({ reason: 'يجب إنشاء إصدار جديد قبل تغيير المنشور' }).expect(409);
    const response = await auth(http().post('/api/guidance/assessment-attempts'), student.token).send({ trackSlug: 'content-backend', goal: 'اختبار تقييم المسار بإصداره وأسئلته المعزولة', background: 'STUDENT', weeklyHours: 5 }).expect(201);
    const view = unwrap<{ id: string; questions: { id: string; options: { key: string; text: string; correct?: boolean; score?: number }[] }[] }>(response.body);
    expect(view.questions.map((q) => q.id)).toContain(questionId);
    expect(view.questions.map((q) => q.id)).not.toContain(foreign.id);
    expect(view.questions.flatMap((q) => q.options).every((option) => option.correct === undefined && option.score === undefined)).toBe(true);
    const stored = await prisma.guidanceAssessmentAttempt.findUniqueOrThrow({ where: { id: view.id } });
    expect(stored.trackVersionId).toBe(versionId);
    const newVersionId = unwrap<{ id: string }>((await auth(http().post(`/api/guidance/mentor/content/tracks/${trackId}/versions`), mentor.token).expect(201)).body).id;
    const copied = await prisma.guidanceQuestion.findFirstOrThrow({ where: { trackVersionId: newVersionId, variantGroup: 'scoped-knowledge' } });
    expect(copied.id).not.toBe(questionId);
    await auth(http().put(`${bank(newVersionId)}/${copied.id}`), mentor.token).send({ ...question(skills[0]), prompt: 'سؤال محسن في إصدار لاحق لا يمس التقييم السابق' }).expect(200);
    expect((await prisma.guidanceAssessmentAttempt.findUniqueOrThrow({ where: { id: view.id } })).questions).toEqual(stored.questions);
  });

  it('revoking teaching assignment immediately blocks author reads and writes', async () => {
    await auth(http().patch(`/api/guidance/admin/mentors/${mentorProfileId}`), admin.token).send({ trackIds: [] }).expect(200);
    await auth(http().get(bank(versionId)), mentor.token).expect(404);
    await auth(http().post(bank(versionId)), mentor.token).send(question(skills[0])).expect(404);
    expect(await prisma.guidanceQuestion.count({ where: { trackVersionId: versionId } })).toBe(1);
    expect(await prisma.guidanceTrack.count({ where: { id: otherTrackId } })).toBe(1);
  });
});
