import { ConflictException, Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import {
  GUIDANCE_CERTIFICATE_TITLES,
  guidanceVerifyCodeSchema,
  type RecordGuidanceFinalAssessmentInput,
  type RevokeGuidanceCertificateInput,
} from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { graduationChecks, reportSections, skillsReport } from './completion-rules';
import {
  GUIDANCE_COMPLETION_REPOSITORY,
  type CertificateView,
  type CompletionContext,
  type GuidanceCompletionRepository,
  type Notices,
} from './completion.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('غير موجود'),
  NOT_ALLOWED: () => new ConflictException('حالة الاشتراك لا تسمح بالتقييم الختامي'),
  DONE: () => new ConflictException('سُجّل التقييم الختامي وصدرت الشهادة بالفعل'),
  REVOKED: () => new ConflictException('هذه الشهادة ملغاة بالفعل'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

const withTitle = (certificate: CertificateView) => ({ ...certificate, title: GUIDANCE_CERTIFICATE_TITLES[certificate.kind] });
const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? '';

/**
 * التخرج والشهادة والتقرير (§21). التقرير متاح للطالب في كل حال — من لم يستوفِ الشروط
 * يرى تقدّمه وما ينقصه. والشهادة تصدر بتسجيل المرشد التقييم الختامي بعد اكتمال الشروط.
 */
@Injectable()
export class GuidanceCompletionService {
  private readonly logger = new Logger(GuidanceCompletionService.name);

  constructor(
    @Inject(GUIDANCE_COMPLETION_REPOSITORY) private readonly repo: GuidanceCompletionRepository,
    private readonly notifications: NotificationsService,
  ) {}

  private async broadcast(notices: Notices) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  /** التقرير بعمق باقة الطالب: Pro يضيف تفصيل الـRubric والمشروع، وUltimate الاستعداد المهني والدفاع. */
  private report(ctx: CompletionContext, audience: 'student' | 'staff') {
    const sections = reportSections(ctx.package.tier);
    const a = ctx.assessment;
    return {
      enrollmentId: ctx.enrollmentId,
      status: ctx.status,
      startsAt: ctx.startsAt,
      endsAt: ctx.endsAt,
      student: ctx.student,
      trackTitle: ctx.trackTitle,
      package: ctx.package,
      sections,
      checks: graduationChecks({
        milestones: ctx.milestones,
        project: ctx.project,
        openAppeals: ctx.openAppeals,
        assessed: Boolean(a),
      }),
      skills: skillsReport(ctx.trackSkills, ctx.assessedSkills, ctx.evidence),
      outputs: ctx.milestones
        .filter((m) => m.status === 'PASSED')
        .map((m) => ({ title: m.title, expectedOutput: m.expectedOutput, passedAt: m.passedAt })),
      rubric: sections.rubricDetail
        ? ctx.milestones.filter((m) => m.review).map((m) => ({ title: m.title, scorePercent: m.review!.scorePercent, scores: m.review!.scores }))
        : null,
      project: ctx.project
        ? {
            title: ctx.project.title,
            status: ctx.project.status,
            passedAt: ctx.project.passedAt,
            review: sections.rubricDetail ? ctx.project.review : null,
            defenseNotes: sections.career ? ctx.project.defenseNotes : null,
          }
        : null,
      assessment: a
        ? {
            summary: a.summary,
            developmentPoints: a.developmentPoints,
            verification: a.verification,
            readiness: sections.career ? a.readiness : null,
            recommendation: sections.career ? a.recommendation : null,
            assessedAt: a.createdAt,
            // الطالب يرى الاسم الأول لمرشده فقط.
            assessor: audience === 'student' ? firstName(a.assessor.fullName) : a.assessor.fullName,
          }
        : null,
      certificate: ctx.certificate ? withTitle(ctx.certificate) : null,
    };
  }

  async studentReport(userId: string, enrollmentId: string) {
    const ctx = await this.repo.context(enrollmentId);
    if (!ctx || ctx.userId !== userId) throw new NotFoundException('الاشتراك غير موجود');
    return this.report(ctx, 'student');
  }

  async mentorReport(user: AuthUser, enrollmentId: string) {
    const ctx = await this.repo.context(enrollmentId);
    const allowed = ctx && (user.role === ROLES.ADMIN || ctx.mentorUserId === user.id);
    if (!ctx || !allowed) throw new NotFoundException('الاشتراك غير موجود');
    return this.report(ctx, 'staff');
  }

  async complete(mentorUserId: string, enrollmentId: string, assessment: RecordGuidanceFinalAssessmentInput) {
    const result = await this.repo.complete({ mentorUserId, enrollmentId, assessment, now: new Date() });
    if (!result.ok) {
      if (result.reason === 'NOT_READY') {
        throw new UnprocessableEntityException({ message: 'لم تكتمل شروط التخرج بعد', issues: result.issues });
      }
      if (result.reason === 'INCOMPLETE') {
        throw new UnprocessableEntityException({ message: 'التقييم الختامي ناقص لهذه الباقة', issues: result.issues });
      }
      return refuse(result.reason);
    }
    await this.broadcast(result.notices);
    return { certificate: result.certificate };
  }

  /** تحقق عام برمز التحقق: بيانات محدودة، والملغاة تُعرض ملغاة لا «غير موجودة». */
  async verify(code: string) {
    const parsed = guidanceVerifyCodeSchema.safeParse(code);
    const certificate = parsed.success ? await this.repo.verify(parsed.data) : null;
    if (!certificate) throw new NotFoundException('لا شهادة بهذا الرمز');
    return {
      valid: certificate.revokedAt === null,
      revoked: certificate.revokedAt !== null,
      title: GUIDANCE_CERTIFICATE_TITLES[certificate.kind],
      number: certificate.number,
      holderName: certificate.holderName,
      trackTitle: certificate.trackTitle,
      issuedAt: certificate.issuedAt,
    };
  }

  async adminCertificates() {
    return (await this.repo.adminCertificates()).map(withTitle);
  }

  async revoke(actorId: string, certificateId: string, input: RevokeGuidanceCertificateInput) {
    const result = await this.repo.revoke({ actorId, certificateId, reason: input.reason, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }
}
