import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  GUIDANCE_CERTIFICATE_TITLES,
  certificateKindForTier,
  type RecordGuidanceFinalAssessmentInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { assignedMentorUser, lockEnrollment, writeNotices } from '../journey/journey.prisma.repository';
import { certificateNumber, graduationChecks, holderName, readyForAssessment, verifyCodeFrom } from './completion-rules';
import type {
  CertificateView,
  CompletionContext,
  Fail,
  GuidanceCompletionRepository,
  Notices,
  PublicCertificate,
  ReviewScore,
} from './completion.repository';

const CERTIFICATE_SELECT = {
  id: true,
  number: true,
  verifyCode: true,
  kind: true,
  holderName: true,
  trackTitle: true,
  packageName: true,
  issuedAt: true,
  revokedAt: true,
  revokeReason: true,
} satisfies Prisma.GuidanceCertificateSelect;

@Injectable()
export class GuidanceCompletionPrismaRepository implements GuidanceCompletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async context(enrollmentId: string): Promise<CompletionContext | null> {
    const e = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        id: true,
        userId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        trackVersionId: true,
        user: { select: { fullName: true } },
        track: { select: { title: true } },
        package: { select: { name: true, tier: true } },
        assessmentResult: { select: { skills: true } },
        assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true } } } },
        progress: {
          where: { inPlan: true },
          orderBy: { position: 'asc' },
          select: {
            milestoneId: true,
            status: true,
            passedAt: true,
            milestone: { select: { title: true, expectedOutput: true, isRequired: true } },
          },
        },
        skillEvidence: { select: { skillId: true, level: true, submission: { select: { milestone: { select: { title: true } } } } } },
        // المراجعات التي أجازت: درجات المراحل وتنفيذ المشروع لتفصيل الـRubric في التقرير.
        submissions: {
          where: { kind: { in: ['MILESTONE', 'PROJECT'] }, review: { decision: 'PASSED' } },
          select: { kind: true, milestoneId: true, review: { select: { scorePercent: true, scores: true } } },
        },
        project: { select: { title: true, status: true, passedAt: true, defenseNotes: true } },
        appeals: { where: { status: 'OPEN' }, select: { id: true } },
        finalAssessment: {
          select: {
            summary: true,
            developmentPoints: true,
            verification: true,
            readiness: true,
            recommendation: true,
            createdAt: true,
            assessor: { select: { fullName: true } },
          },
        },
        certificate: { select: CERTIFICATE_SELECT },
      },
    });
    if (!e) return null;
    const trackSkills = await this.prisma.guidanceTrackSkill.findMany({
      where: { versionId: e.trackVersionId },
      orderBy: { position: 'asc' },
      select: { skillId: true, targetLevel: true, skill: { select: { name: true } } },
    });
    const passedReview = new Map<string, ReviewScore>();
    let projectReview: ReviewScore | null = null;
    for (const s of e.submissions) {
      if (!s.review) continue;
      if (s.kind === 'PROJECT') projectReview = s.review;
      else if (s.milestoneId) passedReview.set(s.milestoneId, s.review);
    }
    return {
      enrollmentId: e.id,
      userId: e.userId,
      mentorUserId: e.assignments[0]?.mentor.userId ?? null,
      status: e.status,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      student: e.user,
      trackTitle: e.track.title,
      package: e.package,
      trackSkills: trackSkills.map((s) => ({ skillId: s.skillId, name: s.skill.name, targetLevel: s.targetLevel })),
      assessedSkills: e.assessmentResult?.skills ?? null,
      evidence: e.skillEvidence.map((ev) => ({ skillId: ev.skillId, level: ev.level, source: ev.submission.milestone?.title ?? '' })),
      milestones: e.progress.map((p) => ({
        title: p.milestone.title,
        expectedOutput: p.milestone.expectedOutput,
        isRequired: p.milestone.isRequired,
        status: p.status,
        passedAt: p.passedAt,
        review: passedReview.get(p.milestoneId) ?? null,
      })),
      project: e.project ? { ...e.project, review: projectReview } : null,
      openAppeals: e.appeals.length,
      assessment: e.finalAssessment,
      certificate: e.certificate,
    };
  }

  async complete(input: { mentorUserId: string; enrollmentId: string; assessment: RecordGuidanceFinalAssessmentInput; now: Date }) {
    type Out =
      | { ok: true; certificate: { number: string; verifyCode: string }; notices: Notices }
      | Fail<'NOT_FOUND' | 'NOT_ALLOWED' | 'DONE'>
      | { ok: false; reason: 'NOT_READY' | 'INCOMPLETE'; issues: string[] };
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const enrollment = await lockEnrollment(tx, input.enrollmentId);
      if (!enrollment || (await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      if (enrollment.status === 'COMPLETED') return { ok: false, reason: 'DONE' };
      // من أتمّ شروطه داخل مدته لا يخسر شهادته إن تأخّر تسجيل التقييم الختامي إلى ما بعدها.
      if (enrollment.status !== 'ACTIVE' && enrollment.status !== 'EXPIRED') return { ok: false, reason: 'NOT_ALLOWED' };

      const [progress, project, openAppeals, detail] = await Promise.all([
        tx.guidanceMilestoneProgress.findMany({
          where: { enrollmentId: enrollment.id, inPlan: true },
          select: { status: true, milestone: { select: { title: true, isRequired: true } } },
        }),
        tx.guidanceProject.findUnique({ where: { enrollmentId: enrollment.id }, select: { status: true, defenseAt: true } }),
        tx.guidanceReviewAppeal.count({ where: { enrollmentId: enrollment.id, status: 'OPEN' } }),
        tx.guidanceEnrollment.findUniqueOrThrow({
          where: { id: enrollment.id },
          select: { user: { select: { fullName: true } }, track: { select: { title: true } }, package: { select: { name: true, tier: true } } },
        }),
      ]);
      // الشروط تُفحص في معاملة الإصدار نفسها وتحت قفل الاشتراك — لا شهادة بلا المتطلبات الحرجة (AC-07).
      const ready = readyForAssessment(
        graduationChecks({
          milestones: progress.map((p) => ({ title: p.milestone.title, isRequired: p.milestone.isRequired, status: p.status })),
          project,
          openAppeals,
          assessed: false,
        }),
      );
      if (!ready.ok) return { ok: false, reason: 'NOT_READY', issues: ready.issues };

      const missing: string[] = [];
      if (!project?.defenseAt && !input.assessment.verification) missing.push('سجّل أسئلة التحقق من الفهم ونتيجتها (لا دفاع في هذه الباقة)');
      if (detail.package.tier === 'ULTIMATE') {
        if (!input.assessment.readiness) missing.push('باقة Ultimate: اكتب تقرير الاستعداد المهني');
        if (!input.assessment.recommendation) missing.push('باقة Ultimate: اكتب التوصية التالية');
      }
      if (missing.length > 0) return { ok: false, reason: 'INCOMPLETE', issues: missing };

      await tx.guidanceFinalAssessment.create({
        data: {
          enrollmentId: enrollment.id,
          assessorId: input.mentorUserId,
          summary: input.assessment.summary,
          developmentPoints: input.assessment.developmentPoints,
          verification: input.assessment.verification ?? null,
          readiness: input.assessment.readiness ?? null,
          recommendation: input.assessment.recommendation ?? null,
        },
      });
      await tx.guidanceEnrollment.update({ where: { id: enrollment.id }, data: { status: 'COMPLETED' } });

      const [{ seq }] = await tx.$queryRaw<[{ seq: bigint }]>`SELECT nextval('guidance_certificate_number_seq') AS seq`;
      const kind = certificateKindForTier(detail.package.tier);
      const certificate = await tx.guidanceCertificate.create({
        data: {
          enrollmentId: enrollment.id,
          number: certificateNumber(input.now.getUTCFullYear(), Number(seq)),
          verifyCode: verifyCodeFrom(randomBytes(16)),
          kind,
          holderName: holderName(detail.user.fullName),
          trackTitle: detail.track.title,
          packageName: detail.package.name,
          issuedAt: input.now,
        },
        select: { id: true, number: true, verifyCode: true },
      });
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: 'enrollment.complete',
          entityType: 'GuidanceEnrollment',
          entityId: enrollment.id,
          metadata: { certificateId: certificate.id, number: certificate.number },
        },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: `مبروك! صدرت ${GUIDANCE_CERTIFICATE_TITLES[kind]}`,
          message: `أتممت «${detail.track.title}». شهادتك برقم ${certificate.number} وتقريرك الختامي جاهزان.`,
          data: { enrollmentId: enrollment.id, certificateId: certificate.id },
          dedupeKey: `guidance-certificate:${certificate.id}:issued`,
        },
      ];
      return { ok: true, certificate: { number: certificate.number, verifyCode: certificate.verifyCode }, notices: await writeNotices(tx, notices) };
    });
  }

  verify(code: string): Promise<PublicCertificate | null> {
    // بيانات محدودة للعموم (§21): لا بريد ولا باقة ولا سبب الإلغاء.
    return this.prisma.guidanceCertificate.findUnique({
      where: { verifyCode: code },
      select: { number: true, kind: true, holderName: true, trackTitle: true, issuedAt: true, revokedAt: true },
    });
  }

  adminCertificates(): Promise<CertificateView[]> {
    return this.prisma.guidanceCertificate.findMany({ orderBy: { issuedAt: 'desc' }, take: 200, select: CERTIFICATE_SELECT });
  }

  async revoke(input: { actorId: string; certificateId: string; reason: string; now: Date }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'REVOKED'>> => {
      const rows = await tx.$queryRaw<{ id: string; number: string; enrollmentId: string; revokedAt: Date | null }[]>`
        SELECT id, number, "enrollmentId", "revokedAt" FROM guidance_certificates WHERE id = ${input.certificateId}::uuid FOR UPDATE`;
      const certificate = rows[0];
      if (!certificate) return { ok: false, reason: 'NOT_FOUND' };
      if (certificate.revokedAt) return { ok: false, reason: 'REVOKED' };
      // الإلغاء وسمٌ: الرقم ورمز التحقق يبقيان، وصفحة التحقق تعرضها «ملغاة».
      await tx.guidanceCertificate.update({
        where: { id: certificate.id },
        data: { revokedAt: input.now, revokedById: input.actorId, revokeReason: input.reason },
      });
      await tx.guidanceAudit.create({
        data: { actorId: input.actorId, action: 'certificate.revoke', entityType: 'GuidanceCertificate', entityId: certificate.id, reason: input.reason },
      });
      const enrollment = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: certificate.enrollmentId }, select: { userId: true } });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: `أُلغيت شهادتك رقم ${certificate.number}`,
          message: `السبب: ${input.reason}`,
          data: { enrollmentId: certificate.enrollmentId, certificateId: certificate.id },
          dedupeKey: `guidance-certificate:${certificate.id}:revoked`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }
}
