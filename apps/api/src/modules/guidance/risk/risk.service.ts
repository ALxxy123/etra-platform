import { ConflictException, Inject, Injectable, NotFoundException, Optional, UnprocessableEntityException } from '@nestjs/common';
import { GuidanceAccessService } from '../core/guidance-access.service';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import { parseGuidanceHolidays, type FollowUpGuidanceRiskInput, type ResolveGuidanceRiskInput } from '@etra/validators';
import { SettingsService } from '../../settings/settings.service';
import { followUpBlock, followUpInstant } from './risk-rules';
import { GUIDANCE_RISK_REPOSITORY, type GuidanceRiskRepository, type RiskFlagRow } from './risk.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('التنبيه غير موجود'),
  RESOLVED: () => new ConflictException('هذا التنبيه أُغلق من قبل'),
  PAST: () => new UnprocessableEntityException('اختر يوماً قادماً للمتابعة'),
  TOO_FAR: () => new UnprocessableEntityException('موعد المتابعة خلال ثلاثين يوماً على الأكثر — أغلق التنبيه إن عولج سببه'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

const SEVERITY_RANK = { HIGH: 0, ATTENTION: 1 } as const;

/**
 * تنبيهات التعثّر للفريق (§33): مالك الإجراء مرشد الاشتراك المعيَّن، والمشرف يرى الكل.
 * التنبيه يُغلق بتوثيق التدخّل، أو تُؤجَّل متابعته بما تمّ. الطالب لا يرى شيئاً من هذا.
 */
@Injectable()
export class GuidanceRiskService {
  constructor(
    @Inject(GUIDANCE_RISK_REPOSITORY) private readonly repo: GuidanceRiskRepository,
    private readonly settings: SettingsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  /** أيام لا تُحتسب غياباً على الطالب. */
  async excludedDays(): Promise<ReadonlySet<string>> {
    return new Set(parseGuidanceHolidays(await this.settings.get('guidance.risk.excludedDays')));
  }

  private view(rows: RiskFlagRow[], now: Date) {
    const list = rows.map((row) => ({ ...row, followUpDue: row.status === 'OPEN' && row.followUpAt <= now }));
    // المفتوح أولاً: ما حان موعد متابعته، ثم الأعلى درجة، ثم الأقدم. والمغلق بعده بالأحدث.
    const open = list
      .filter((f) => f.status === 'OPEN')
      .sort(
        (a, b) =>
          Number(b.followUpDue) - Number(a.followUpDue) ||
          SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
    return [...open, ...list.filter((f) => f.status !== 'OPEN')];
  }

  async mentorList(mentorUserId: string) {
    const rows = await this.repo.mentorList(mentorUserId);
    return this.view(this.access ? await this.access.filterEnrollmentRows({ id: mentorUserId, role: 'MENTOR' }, rows) : rows, new Date());
  }

  async adminList() {
    return this.view(await this.repo.adminList(), new Date());
  }

  private actor(user: AuthUser) {
    return { id: user.id, admin: user.role === ROLES.ADMIN };
  }

  async resolve(user: AuthUser, flagId: string, input: ResolveGuidanceRiskInput) {
    const result = await this.repo.resolve({ flagId, actor: this.actor(user), intervention: input.intervention, note: input.note, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    return { ok: true };
  }

  async followUp(user: AuthUser, flagId: string, input: FollowUpGuidanceRiskInput) {
    const block = followUpBlock(input.followUpOn, new Date());
    if (block) return refuse(block);
    const result = await this.repo.followUp({ flagId, actor: this.actor(user), followUpAt: followUpInstant(input.followUpOn), note: input.note });
    if (!result.ok) return refuse(result.reason);
    return { ok: true };
  }
}
