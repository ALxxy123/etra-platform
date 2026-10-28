import { reviewSlaInTx } from '../reviews/review-sla';
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  GUIDANCE_PROJECT_CYCLES_KEY,
  type AssignGuidanceProjectInput,
  type GuidanceEvidenceItem,
  type GuidanceProjectStatus,
  type RecordGuidanceDefenseInput,
  type ReviewGuidanceProjectInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { scoreRubric } from '../journey/journey-rules';
import { assignedMentorUser, lockActiveEnrollment, lockEnrollment, writeNotices } from '../journey/journey.prisma.repository';
import { GuidanceEntitlementLedger } from '../packages/entitlement-ledger.service';
import { passAllowed } from '../progress/progress-rules';
import { attachEvidenceFilesInTx, resolveEvidenceInTx } from '../evidence/evidence-files';
import {
  buildSubmitBlock,
  canEditBrief,
  canReviewStage,
  designSubmitBlock,
  projectGates,
  statusAfterReview,
  usesCycle,
  type ProjectStage,
} from './project-rules';
import { acceptProjectInTx, lockProjectInTx } from './project-sync';
import type {
  Fail,
  GuidanceProjectRepository,
  Notices,
  ProjectContext,
  ProjectRubric,
  ProjectSubmission,
  ProjectSubmitFail,
} from './project.repository';

const KIND = { DESIGN: 'PROJECT_DESIGN', BUILD: 'PROJECT' } as const;
const STAGE_LABEL: Record<ProjectStage, string> = { DESIGN: 'تصميم المشروع', BUILD: 'المشروع النهائي' };

const RUBRIC_SELECT = {
  id: true,
  key: true,
  title: true,
  passingScore: true,
  criteria: { orderBy: { position: 'asc' }, select: { id: true, title: true, description: true, weight: true, isCritical: true } },
} satisfies Prisma.GuidanceRubricSelect;

@Injectable()
export class GuidanceProjectPrismaRepository implements GuidanceProjectRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: GuidanceEntitlementLedger,
  ) {}

  async context(enrollmentId: string): Promise<ProjectContext | null> {
    const e = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        id: true,
        userId: true,
        status: true,
        endsAt: true,
        trackVersionId: true,
        entitlementSnapshot: true,
        user: { select: { fullName: true } },
        track: { select: { title: true } },
        assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true } } } },
        sessions: {
          where: { status: 'COMPLETED', purpose: { not: 'DIAGNOSIS' } },
          orderBy: { startAt: 'desc' },
          select: { id: true, startAt: true },
        },
        balances: { where: { key: GUIDANCE_PROJECT_CYCLES_KEY }, select: { granted: true, reserved: true, consumed: true } },
        project: {
          select: {
            id: true,
            title: true,
            brief: true,
            deliverables: true,
            evidenceTypes: true,
            requiresDesign: true,
            requiresDefense: true,
            status: true,
            dueAt: true,
            acceptedAt: true,
            passedAt: true,
            defenseNotes: true,
            defenseAt: true,
            defenseSessionId: true,
            rubric: { select: RUBRIC_SELECT },
            submissions: {
              orderBy: { submittedAt: 'desc' },
              select: {
                id: true,
                kind: true,
                attempt: true,
                evidence: true,
                note: true,
                status: true,
                submittedAt: true, reviewDueAt: true,
                review: {
                  select: {
                    id: true,
                    decision: true,
                    scorePercent: true,
                    criticalMet: true,
                    scores: true,
                    feedback: true,
                    internalNotes: true,
                    dueAt: true,
                    createdAt: true,
                    appeals: {
                      orderBy: { createdAt: 'desc' },
                      take: 1,
                      select: { id: true, status: true, reason: true, resolution: true, createdAt: true, resolvedAt: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!e) return null;
    const rubrics: ProjectRubric[] = await this.prisma.guidanceRubric.findMany({
      where: { versionId: e.trackVersionId },
      orderBy: { key: 'asc' },
      select: RUBRIC_SELECT,
    });
    const balance = e.balances[0];
    const p = e.project;
    return {
      enrollmentId: e.id,
      userId: e.userId,
      mentorUserId: e.assignments[0]?.mentor.userId ?? null,
      enrollmentStatus: e.status,
      endsAt: e.endsAt,
      trackTitle: e.track.title,
      student: e.user,
      gates: projectGates(e.entitlementSnapshot),
      rubrics,
      cycles: balance ? { granted: balance.granted, available: balance.granted - balance.reserved - balance.consumed } : null,
      completedSessions: e.sessions,
      project: p
        ? {
            id: p.id,
            title: p.title,
            brief: p.brief,
            deliverables: p.deliverables,
            evidenceTypes: p.evidenceTypes,
            requiresDesign: p.requiresDesign,
            requiresDefense: p.requiresDefense,
            status: p.status,
            dueAt: p.dueAt,
            acceptedAt: p.acceptedAt,
            passedAt: p.passedAt,
            defense: p.defenseAt && p.defenseNotes && p.defenseSessionId ? { notes: p.defenseNotes, at: p.defenseAt, sessionId: p.defenseSessionId } : null,
            rubric: p.rubric,
            submissions: p.submissions.map(
              (s): ProjectSubmission => ({
                ...s,
                kind: s.kind as ProjectSubmission['kind'],
                review: s.review ? { ...s.review, appeals: undefined, appeal: s.review.appeals[0] ?? null } as ProjectSubmission['review'] : null,
              }),
            ),
          }
        : null,
    };
  }

  // ─────────────────────────────── المرشد: الإسناد ───────────────────────────────

  async assign(input: { mentorUserId: string; enrollmentId: string; project: AssignGuidanceProjectInput }) {
    type Out = { ok: true; projectId: string; created: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_ACTIVE' | 'BAD_RUBRIC' | 'LOCKED'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const enrollment = await lockEnrollment(tx, input.enrollmentId);
      if (!enrollment || (await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      // المشروع يُسنَد وخطة الطالب معتمدة ومدته جارية.
      if (enrollment.status !== 'ACTIVE') return { ok: false, reason: 'NOT_ACTIVE' };
      // الـRubric من إصدار مسار الطالب نفسه — لا من إصدار أحدث ولا من مسار آخر (AC-05).
      const rubric = await tx.guidanceRubric.findFirst({
        where: { id: input.project.rubricId, versionId: enrollment.trackVersionId },
        select: { id: true },
      });
      if (!rubric) return { ok: false, reason: 'BAD_RUBRIC' };

      const data = {
        title: input.project.title,
        brief: input.project.brief,
        deliverables: input.project.deliverables,
        rubricId: rubric.id,
        evidenceTypes: input.project.evidenceTypes,
        dueAt: input.project.dueAt ? new Date(input.project.dueAt) : null,
      };
      const existing = await lockProjectInTx(tx, { enrollmentId: enrollment.id });
      let projectId: string;
      if (existing) {
        const submissions = await tx.guidanceSubmission.count({ where: { projectId: existing.id } });
        if (!canEditBrief(existing.status, submissions)) return { ok: false, reason: 'LOCKED' };
        await tx.guidanceProject.update({ where: { id: existing.id }, data });
        projectId = existing.id;
      } else {
        const snapshot = await tx.guidanceEnrollment.findUniqueOrThrow({
          where: { id: enrollment.id },
          select: { entitlementSnapshot: true },
        });
        const created = await tx.guidanceProject.create({
          data: { ...data, ...projectGates(snapshot.entitlementSnapshot), enrollmentId: enrollment.id, assignedById: input.mentorUserId },
          select: { id: true },
        });
        projectId = created.id;
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: existing ? 'project.update' : 'project.assign',
          entityType: 'GuidanceProject',
          entityId: projectId,
          metadata: { enrollmentId: enrollment.id, rubricId: rubric.id },
        },
      });
      const notices: Notices = existing
        ? []
        : [
            {
              userId: enrollment.userId,
              type: 'SYSTEM',
              title: 'أُسند إليك مشروعك النهائي',
              message: `«${input.project.title}» — اقرأ السيناريو والمخرجات المطلوبة وابدأ.`,
              data: { enrollmentId: enrollment.id, projectId },
              dedupeKey: `guidance-project:${projectId}:assigned`,
            },
          ];
      return { ok: true, projectId, created: !existing, notices: await writeNotices(tx, notices) };
    });
  }

  // ─────────────────────────────── الطالب: التسليم ───────────────────────────────

  async submit(input: { userId: string; enrollmentId: string; stage: ProjectStage; evidence: GuidanceEvidenceItem[]; note?: string; now: Date }) {
    type Out = { ok: true; submissionId: string; usedCycle: boolean; notices: Notices } | Fail<ProjectSubmitFail>;
    try {
      return await this.prisma.$transaction(async (tx): Promise<Out> => {
        const guard = await lockActiveEnrollment(tx, input.enrollmentId, input.userId, input.now);
        if ('fail' in guard) return { ok: false, reason: guard.fail };
        const project = await lockProjectInTx(tx, { enrollmentId: input.enrollmentId });
        if (!project) return { ok: false, reason: 'NO_PROJECT' };
        const block = input.stage === 'DESIGN' ? designSubmitBlock(project) : buildSubmitBlock(project);
        if (block) return { ok: false, reason: block };
        // اعتراض مفتوح على آخر مراجعة: لا تُستهلك دورة قبل البتّ فيه.
        const openAppeal = await tx.guidanceReviewAppeal.count({ where: { status: 'OPEN', review: { submission: { projectId: project.id } } } });
        if (openAppeal > 0) return { ok: false, reason: 'APPEAL_OPEN' };
        const detail = await tx.guidanceProject.findUniqueOrThrow({ where: { id: project.id }, select: { title: true, evidenceTypes: true } });
        const allowed = new Set<string>(detail.evidenceTypes);
        if (input.evidence.some((e) => !allowed.has(e.type))) return { ok: false, reason: 'BAD_EVIDENCE' };
        // قبل خصم دورة الإعادة: ملف غير صالح لا يستهلك رصيداً.
        const evidence = await resolveEvidenceInTx(tx, { enrollmentId: input.enrollmentId, userId: input.userId, evidence: input.evidence });
        if (!evidence) return { ok: false, reason: 'BAD_FILE' };

        const kind = KIND[input.stage];
        const attempt = (await tx.guidanceSubmission.count({ where: { projectId: project.id, kind } })) + 1;
        const cycle = input.stage === 'BUILD' && usesCycle(attempt);
        if (cycle) {
          // إعادة التسليم من رصيد الباقة (ملحق ب): الفحص والخصم تحت قفل صفّ الرصيد، في معاملة التسليم.
          const rows = await tx.$queryRaw<{ granted: number; reserved: number; consumed: number }[]>`
            SELECT granted, reserved, consumed FROM guidance_entitlement_balances
            WHERE "enrollmentId" = ${input.enrollmentId}::uuid AND key = ${GUIDANCE_PROJECT_CYCLES_KEY} FOR UPDATE`;
          const balance = rows[0];
          if (!balance || balance.granted - balance.reserved - balance.consumed < 1) return { ok: false, reason: 'NO_CYCLES' };
          const base = `project:${project.id}:resubmit:${attempt}`;
          const reserved = await this.ledger.reserveInTx(tx, {
            enrollmentId: input.enrollmentId,
            key: GUIDANCE_PROJECT_CYCLES_KEY,
            quantity: 1,
            idempotencyKey: `${base}:reserve`,
            reason: `إعادة تسليم المشروع النهائي (المحاولة ${attempt})`,
            actorId: input.userId,
          });
          await this.ledger.settleInTx(tx, 'CONSUME', {
            reservationId: reserved.entryId,
            idempotencyKey: `${base}:consume`,
            reason: `إعادة تسليم المشروع النهائي (المحاولة ${attempt})`,
            actorId: input.userId,
          });
        }

        const reviewSla = await reviewSlaInTx(tx, input.now);
        const submission = await tx.guidanceSubmission.create({
          data: {
            ...reviewSla,
            enrollmentId: input.enrollmentId,
            kind,
            projectId: project.id,
            attempt,
            evidence: evidence.stored as unknown as Prisma.InputJsonValue,
            note: input.note ?? null,
            submittedById: input.userId,
          },
          select: { id: true },
        });
        await attachEvidenceFilesInTx(tx, evidence.fileIds, submission.id, input.now);
        await tx.guidanceProject.update({
          where: { id: project.id },
          data: { status: input.stage === 'DESIGN' ? 'DESIGN_REVIEW' : 'REVIEW' },
        });
        const mentorUserId = await assignedMentorUser(tx, input.enrollmentId);
        const student = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { fullName: true } });
        const notices: Notices = mentorUserId
          ? [
              {
                userId: mentorUserId,
                type: 'SYSTEM',
                title: `${STAGE_LABEL[input.stage]} ينتظر مراجعتك`,
                message: `${student.fullName} سلّم ${input.stage === 'DESIGN' ? 'تصميم' : 'تنفيذ'} «${detail.title}» (المحاولة ${attempt.toLocaleString('ar-SA')}).`,
                data: { enrollmentId: input.enrollmentId, submissionId: submission.id },
                dedupeKey: `guidance-submission:${submission.id}:submitted:${mentorUserId}`,
              },
            ]
          : [];
        return { ok: true, submissionId: submission.id, usedCycle: cycle, notices: await writeNotices(tx, notices) };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return { ok: false as const, reason: 'PENDING_REVIEW' as const };
      throw error;
    }
  }

  // ─────────────────────────────── المرشد: المراجعة والدفاع ───────────────────────────────

  async review(input: { mentorUserId: string; submissionId: string; review: ReviewGuidanceProjectInput; now: Date }) {
    type Out =
      | { ok: true; status: GuidanceProjectStatus; notices: Notices }
      | Fail<'NOT_FOUND' | 'NOT_REVIEWABLE'>
      | { ok: false; reason: 'BAD_SCORES' | 'CANNOT_PASS'; error: string };
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const found = await tx.guidanceSubmission.findUnique({
        where: { id: input.submissionId },
        select: { kind: true, enrollmentId: true, projectId: true },
      });
      if (!found || !found.projectId || (found.kind !== 'PROJECT_DESIGN' && found.kind !== 'PROJECT')) return { ok: false, reason: 'NOT_FOUND' };
      const stage: ProjectStage = found.kind === 'PROJECT_DESIGN' ? 'DESIGN' : 'BUILD';
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      if ((await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      const project = (await lockProjectInTx(tx, { id: found.projectId }))!;
      const submission = await tx.guidanceSubmission.findUniqueOrThrow({ where: { id: input.submissionId }, select: { status: true } });
      if (submission.status !== 'SUBMITTED' || !canReviewStage(stage, project.status)) return { ok: false, reason: 'NOT_REVIEWABLE' };

      const detail = await tx.guidanceProject.findUniqueOrThrow({
        where: { id: project.id },
        select: { title: true, rubric: { select: { passingScore: true, criteria: { orderBy: { position: 'asc' }, select: { id: true, title: true, weight: true, isCritical: true } } } } },
      });
      // بوابة التصميم قرار وملاحظة؛ الـRubric لتنفيذ المشروع.
      const scored = scoreRubric(stage === 'BUILD' ? detail.rubric.criteria : [], input.review.scores);
      if (!scored.ok) {
        return { ok: false, reason: 'BAD_SCORES', error: stage === 'DESIGN' ? 'بوابة التصميم تُراجَع بملاحظة لا بدرجات' : scored.error };
      }
      const passed = input.review.decision === 'PASSED';
      if (passed && stage === 'BUILD') {
        const allowed = passAllowed(scored, detail.rubric.passingScore);
        if (!allowed.ok) return { ok: false, reason: 'CANNOT_PASS', error: allowed.error };
      }

      const review = await tx.guidanceReview.create({
        data: {
          submissionId: input.submissionId,
          reviewerId: input.mentorUserId,
          decision: input.review.decision,
          scores: scored.rows as unknown as Prisma.InputJsonValue,
          scorePercent: scored.scorePercent,
          criticalMet: scored.criticalMet,
          feedback: input.review.feedback,
          internalNotes: input.review.internalNotes ?? null,
          dueAt: !passed && input.review.dueAt ? new Date(input.review.dueAt) : null,
        },
        select: { id: true },
      });
      await tx.guidanceSubmission.update({ where: { id: input.submissionId }, data: { status: 'REVIEWED' } });
      let status: GuidanceProjectStatus;
      if (stage === 'BUILD' && passed) {
        status = await acceptProjectInTx(tx, project, input.now);
      } else {
        status = statusAfterReview(stage, input.review.decision, project.requiresDefense);
        await tx.guidanceProject.update({ where: { id: project.id }, data: { status } });
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: `project.${stage === 'DESIGN' ? 'design' : 'build'}.${passed ? 'pass' : 'changes'}`,
          entityType: 'GuidanceSubmission',
          entityId: input.submissionId,
          metadata: { projectId: project.id, status, scorePercent: scored.scorePercent },
        },
      });
      const MESSAGE: Record<GuidanceProjectStatus, [string, string] | null> = {
        BUILDING: [`اعتُمد تصميم «${detail.title}»`, 'ابدأ التنفيذ وفق التصميم المعتمد وملاحظة مرشدك.'],
        DESIGN_CHANGES: [`مطلوب تعديل في تصميم «${detail.title}»`, 'راجع ملاحظة مرشدك وأعد تسليم التصميم.'],
        CHANGES_REQUESTED: [`مطلوب تعديل في «${detail.title}»`, 'راجع ملاحظة مرشدك. إعادة التسليم تستهلك دورة من باقتك.'],
        DEFENSE: [`قُبل تنفيذ «${detail.title}»`, 'بقي الدفاع: احجز جلسة مع مرشدك لمناقشة مشروعك.'],
        PASSED: [`اجتزت مشروعك النهائي «${detail.title}»`, 'أحسنت! اكتمل مشروعك النهائي.'],
        ASSIGNED: null,
        DESIGN_REVIEW: null,
        REVIEW: null,
      };
      const text = MESSAGE[status];
      const notices: Notices = text
        ? [
            {
              userId: enrollment.userId,
              type: 'SYSTEM',
              title: text[0],
              message: text[1],
              data: { enrollmentId: enrollment.id, projectId: project.id },
              dedupeKey: `guidance-review:${review.id}:${status}:${enrollment.userId}`,
            },
          ]
        : [];
      return { ok: true, status, notices: await writeNotices(tx, notices) };
    });
  }

  async defense(input: { mentorUserId: string; projectId: string; defense: RecordGuidanceDefenseInput; now: Date }) {
    type Out = { ok: true; passed: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_DEFENSE' | 'BAD_SESSION'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const found = await tx.guidanceProject.findUnique({ where: { id: input.projectId }, select: { enrollmentId: true, title: true } });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      if ((await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      const project = (await lockProjectInTx(tx, { id: input.projectId }))!;
      if (project.status !== 'DEFENSE') return { ok: false, reason: 'NOT_DEFENSE' };
      // الدفاع ضمن جلسات الباقة (§20): جلسة مكتملة لهذا الاشتراك، بعد تسليم التنفيذ.
      const delivered = await tx.guidanceSubmission.findFirst({
        where: { projectId: project.id, kind: 'PROJECT' },
        orderBy: { attempt: 'asc' },
        select: { submittedAt: true },
      });
      const session = await tx.guidanceSession.findFirst({
        where: { id: input.defense.sessionId, enrollmentId: enrollment.id, status: 'COMPLETED', purpose: { not: 'DIAGNOSIS' } },
        select: { id: true, startAt: true },
      });
      if (!session || !delivered || session.startAt < delivered.submittedAt) return { ok: false, reason: 'BAD_SESSION' };

      const passed = input.defense.outcome === 'PASSED';
      if (passed) {
        await tx.guidanceProject.update({
          where: { id: project.id },
          data: {
            status: 'PASSED',
            passedAt: input.now,
            defenseSessionId: session.id,
            defenseNotes: input.defense.notes,
            defenseAt: input.now,
            defenseById: input.mentorUserId,
          },
        });
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: passed ? 'project.defense.pass' : 'project.defense.repeat',
          entityType: 'GuidanceProject',
          entityId: project.id,
          reason: input.defense.notes,
          metadata: { sessionId: session.id },
        },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: passed ? `اجتزت دفاع «${found.title}»` : `يُعاد دفاع «${found.title}»`,
          message: passed ? 'أحسنت! اكتمل مشروعك النهائي ودفاعه.' : `ملاحظة مرشدك: ${input.defense.notes}`,
          data: { enrollmentId: enrollment.id, projectId: project.id },
          dedupeKey: `guidance-project:${project.id}:defense:${session.id}:${input.defense.outcome}`,
        },
      ];
      return { ok: true, passed, notices: await writeNotices(tx, notices) };
    });
  }

  // ─────────────────────────────── الأدمن ───────────────────────────────

  async grantCycle(input: { actorId: string; projectId: string; reason: string }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'PASSED'>> => {
      const found = await tx.guidanceProject.findUnique({ where: { id: input.projectId }, select: { enrollmentId: true, title: true } });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      const project = (await lockProjectInTx(tx, { id: input.projectId }))!;
      if (project.status === 'PASSED' || project.status === 'DEFENSE') return { ok: false, reason: 'PASSED' };
      // رصيد مدفوع يتغيّر: بقيد منح في الدفتر وسبب وسجل تدقيق (§34).
      const grant = await this.ledger.grantInTx(tx, {
        enrollmentId: enrollment.id,
        key: GUIDANCE_PROJECT_CYCLES_KEY,
        quantity: 1,
        idempotencyKey: `project:${project.id}:grant:${randomUUID()}`,
        reason: input.reason,
        actorId: input.actorId,
      });
      await tx.guidanceAudit.create({
        data: {
          actorId: input.actorId,
          action: 'project.cycle.grant',
          entityType: 'GuidanceProject',
          entityId: project.id,
          reason: input.reason,
          metadata: { ledgerEntryId: grant.entryId },
        },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: `دورة إعادة تسليم إضافية في «${found.title}»`,
          message: `أُضيفت إلى رصيدك دورة إعادة تسليم: ${input.reason}`,
          data: { enrollmentId: enrollment.id, projectId: project.id },
          dedupeKey: `guidance-project:${project.id}:grant:${grant.entryId}`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }
}
