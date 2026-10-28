import type {
  GuidanceRiskIntervention,
  GuidanceRiskSeverity,
  GuidanceRiskStatus,
  GuidanceRiskType,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';
import type { RiskEvidence, RiskFacts, RiskSignal } from './risk-rules';

export const GUIDANCE_RISK_REPOSITORY = Symbol('GUIDANCE_RISK_REPOSITORY');

export type Notices = CreateNotificationParams[];
export type Fail<R extends string> = { ok: false; reason: R };

/** اشتراك قائم بوقائعه — ما يفحصه كاشف التعثّر. */
export interface RiskCandidate {
  enrollmentId: string;
  facts: RiskFacts;
}

export interface RiskFlagRow {
  id: string;
  enrollmentId: string;
  type: GuidanceRiskType;
  severity: GuidanceRiskSeverity;
  status: GuidanceRiskStatus;
  reason: string;
  evidence: RiskEvidence[];
  followUpAt: Date;
  followUpNote: string | null;
  intervention: GuidanceRiskIntervention | null;
  resolutionNote: string | null;
  resolvedAt: Date | null;
  resolvedBy: { fullName: string } | null;
  createdAt: Date;
  student: { fullName: string };
  trackTitle: string;
  /** مالك الإجراء: مرشد الاشتراك المعيَّن الآن — `null` والمالك المشرف. */
  mentor: { fullName: string } | null;
}

/** تنبيه فُتح أو ارتفعت درجته في فحص — لإبلاغ المشرف بعد الالتزام. */
export interface RecordedFlag {
  flagId: string;
  type: GuidanceRiskType;
  severity: GuidanceRiskSeverity;
  reason: string;
  student: { fullName: string };
}

export interface RecordResult {
  opened: RecordedFlag[];
  escalated: RecordedFlag[];
  notices: Notices;
}

/** من ينفّذ الإجراء: المرشد المعيَّن للاشتراك، أو الأدمن. */
export interface RiskActor {
  id: string;
  admin: boolean;
}

export type RiskActionFail = 'NOT_FOUND' | 'RESOLVED';

export interface GuidanceRiskRepository {
  /** الاشتراكات النشطة داخل مدتها بوقائعها، على دفعات بالمؤشّر. */
  candidates(input: { now: Date; after: string | null; take: number }): Promise<RiskCandidate[]>;
  /** يسجّل إشارات اشتراك واحد تحت قفله: يفتح الجديد، ويحدّث القائم، ولا يكرّر حدثاً سبق. */
  record(input: { enrollmentId: string; signals: RiskSignal[]; now: Date }): Promise<RecordResult>;

  mentorList(mentorUserId: string): Promise<RiskFlagRow[]>;
  adminList(): Promise<RiskFlagRow[]>;

  resolve(input: {
    flagId: string;
    actor: RiskActor;
    intervention: GuidanceRiskIntervention;
    note: string;
    now: Date;
  }): Promise<{ ok: true } | Fail<RiskActionFail>>;
  followUp(input: { flagId: string; actor: RiskActor; followUpAt: Date; note: string }): Promise<{ ok: true } | Fail<RiskActionFail>>;
}
