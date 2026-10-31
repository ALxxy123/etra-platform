import type { INestApplication } from '@nestjs/common';
import { labTemplate, type AttemptView, type CommandResponse } from '@etra/network-core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/database/prisma/prisma.service';
import { applyTestEnv, createTestApp, hasTestDatabase, resetTestSchema, unwrap } from './e2e-setup';
import { auth, seededAccount, setGuidanceEnabled } from './guidance-e2e-helpers';

const suite = hasTestDatabase ? describe : describe.skip;
suite('network author previews run without learner grants (PostgreSQL)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: { id: string; token: string };
  let mentor: { id: string; token: string };
  let otherMentor: { id: string; token: string };
  let student: { id: string; token: string };
  let trackId: string;
  let labId: string;
  const http = () => request(app.getHttpServer());
  const previewPath = (id: string) => `/api/network-labs/studio/previews/${id}`;
  const start = async (actor: { token: string }) => unwrap<AttemptView>((await auth(http().post(`/api/network-labs/studio/labs/${labId}/preview`), actor.token).send({ revision: 0 }).expect(201)).body);
  const command = async (actor: { token: string }, attempt: AttemptView, line: string) => unwrap<CommandResponse>((await auth(http().post(`${previewPath(attempt.id)}/commands`), actor.token).send({ revision: attempt.revision, deviceId: 'sw1', command: line }).expect(201)).body);

  beforeAll(async () => {
    applyTestEnv(); resetTestSchema();
    ({ app, prisma } = await createTestApp());
    admin = await seededAccount(app, prisma, 'network-preview-admin@etra.test', 'ADMIN');
    mentor = await seededAccount(app, prisma, 'network-preview-mentor@etra.test', 'MENTOR');
    otherMentor = await seededAccount(app, prisma, 'network-preview-other@etra.test', 'MENTOR');
    student = await seededAccount(app, prisma, 'network-preview-student@etra.test', 'STUDENT');
    await setGuidanceEnabled(http, admin.token, true);
    const created = unwrap<{ track: { id: string } }>((await auth(http().post('/api/guidance/admin/tracks'), admin.token).send({ slug: 'network-preview-draft', title: 'مسار شبكات مسودة لاختبار المعاينة', family: 'NETWORKS' }).expect(201)).body);
    trackId = created.track.id;
    await auth(http().put(`/api/network-labs/studio/tracks/${trackId}/assignment`), admin.token).send({ mentorId: mentor.id }).expect(200);
    labId = unwrap<{ id: string }>((await auth(http().post(`/api/network-labs/studio/tracks/${trackId}/labs`), admin.token).send(labTemplate('shutdown')).expect(201)).body).id;
  }, 300_000);
  afterAll(async () => { await app?.close(); });

  it('admin and assigned mentor execute, reset and complete real draft previews without learner enrollment', async () => {
    expect(await prisma.guidanceEnrollment.count()).toBe(0);
    expect((await prisma.guidanceTrack.findUniqueOrThrow({ where: { id: trackId } })).launchState).toBe('PREPARATION');
    expect((await prisma.networkLabDefinition.findUniqueOrThrow({ where: { id: labId } })).publishedAt).toBeNull();
    for (const actor of [admin, mentor]) {
      let attempt = await start(actor);
      const before = await command(actor, attempt, 'show interfaces status');
      expect(before.result.ok).toBe(true);
      expect(before.result.output).toMatch(/GigabitEthernet0\/2\s+disabled/);
      attempt = unwrap<AttemptView>((await auth(http().post(`${previewPath(attempt.id)}/reset`), actor.token).send({ revision: before.attempt.revision }).expect(201)).body);
      for (const line of ['enable', 'configure terminal', 'interface gi0/2', 'no shutdown', 'end', 'write memory']) {
        const response = await command(actor, attempt, line);
        expect(response.result.ok).toBe(true);
        attempt = response.attempt;
      }
      expect(attempt.state.devices.sw1!.ports['GigabitEthernet0/2']!.adminUp).toBe(true);
      const submitted = unwrap<AttemptView>((await auth(http().post(`${previewPath(attempt.id)}/submit`), actor.token).send({ revision: attempt.revision }).expect(201)).body);
      expect(submitted.status).toBe('submitted');
      expect(submitted.evaluation).toMatchObject({ passed: true, score: 100 });
      expect(await prisma.networkLabAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).toMatchObject({ userId: actor.id, preview: true, status: 'submitted', score: 100, passed: true, enrollmentId: null });
    }
    expect(await prisma.guidanceEnrollment.count()).toBe(0);
  });

  it('preview ownership, staff role and unpublished student access remain enforced', async () => {
    const attempt = await start(mentor);
    // An unrelated synthetic OPEN track makes Guidance visible to the learner;
    // it must not grant draft/preview access to this PREPARATION track.
    const visibleTrack = await prisma.guidanceTrack.create({ data: { slug: 'network-preview-unrelated-open', title: 'مسار اصطناعي آخر', family: 'PROGRAMMING', launchState: 'OPEN' } });
    try {
      await auth(http().get(previewPath(attempt.id)), otherMentor.token).expect(404);
      await auth(http().post(`${previewPath(attempt.id)}/commands`), otherMentor.token).send({ revision: 0, deviceId: 'sw1', command: 'enable' }).expect(404);
      await auth(http().get(previewPath(attempt.id)), admin.token).expect(404);
      await auth(http().get(previewPath(attempt.id)), student.token).expect(403);
      await auth(http().post(`/api/network-labs/studio/labs/${labId}/preview`), student.token).send({ revision: 0 }).expect(403);
      await auth(http().get(`/api/network-labs/attempts/${attempt.id}`), student.token).expect(404);
      await auth(http().post('/api/network-labs/attempts'), student.token).send({ scenarioId: `lab:${labId}` }).expect(404);
      expect((await prisma.networkLabAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).revision).toBe(0);
    } finally { await prisma.guidanceTrack.update({ where: { id: visibleTrack.id }, data: { deletedAt: new Date() } }); }
  });

  it('revoking the exact author assignment blocks existing preview reads and every mutation', async () => {
    const attempt = await start(mentor);
    // Keep Guidance visible through a different assignment. Otherwise the outer
    // feature guard correctly returns 404 before exact-track authorization runs.
    const otherTrack = await prisma.guidanceTrack.create({ data: { slug: 'network-preview-still-assigned', title: 'مسار تأليف آخر', family: 'NETWORKS' } });
    await auth(http().put(`/api/network-labs/studio/tracks/${otherTrack.id}/assignment`), admin.token).send({ mentorId: mentor.id }).expect(200);
    await auth(http().put(`/api/network-labs/studio/tracks/${trackId}/assignment`), admin.token).send({ mentorId: null }).expect(200);
    try {
      await auth(http().get(previewPath(attempt.id)), mentor.token).expect(403);
      await auth(http().post(`${previewPath(attempt.id)}/commands`), mentor.token).send({ revision: 0, deviceId: 'sw1', command: 'enable' }).expect(403);
      for (const action of ['reset', 'submit']) await auth(http().post(`${previewPath(attempt.id)}/${action}`), mentor.token).send({ revision: 0 }).expect(403);
      expect((await prisma.networkLabAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).revision).toBe(0);
    } finally {
      await auth(http().put(`/api/network-labs/studio/tracks/${trackId}/assignment`), admin.token).send({ mentorId: mentor.id }).expect(200);
      await auth(http().put(`/api/network-labs/studio/tracks/${otherTrack.id}/assignment`), admin.token).send({ mentorId: null }).expect(200);
      await prisma.guidanceTrack.update({ where: { id: otherTrack.id }, data: { deletedAt: new Date() } });
    }
  });

  it('the global switch blocks already-open staff previews', async () => {
    const attempt = await start(admin);
    await setGuidanceEnabled(http, admin.token, false);
    try {
      await auth(http().get(previewPath(attempt.id)), admin.token).expect(404);
      await auth(http().post(`${previewPath(attempt.id)}/commands`), admin.token).send({ revision: 0, deviceId: 'sw1', command: 'enable' }).expect(404);
      for (const action of ['reset', 'submit']) await auth(http().post(`${previewPath(attempt.id)}/${action}`), admin.token).send({ revision: 0 }).expect(404);
      expect((await prisma.networkLabAttempt.findUniqueOrThrow({ where: { id: attempt.id } })).revision).toBe(0);
    } finally { await setGuidanceEnabled(http, admin.token, true); }
  });
});
