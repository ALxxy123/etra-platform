import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GUIDANCE_MENTOR_STATUSES,
  GUIDANCE_ATTEMPT_STAGES,
  GUIDANCE_ATTEMPT_STATUSES,
  GUIDANCE_CONTENT_STATUSES,
  GUIDANCE_QUESTION_KINDS,
  GUIDANCE_EVIDENCE_TYPES,
  GUIDANCE_INTRO_OUTCOMES,
  GUIDANCE_PACKAGE_TIERS,
  GUIDANCE_ENROLLMENT_STATUSES,
  GUIDANCE_SESSION_STATUSES,
  GUIDANCE_SESSION_PURPOSES,
  GUIDANCE_PLAN_STATUSES,
  GUIDANCE_MILESTONE_STATUSES,
  GUIDANCE_APPEAL_STATUSES,
  GUIDANCE_PROJECT_STATUSES,
  GUIDANCE_CERTIFICATE_KINDS,
  GUIDANCE_INQUIRY_STATUSES,
  GUIDANCE_INQUIRY_MESSAGE_KINDS,
  GUIDANCE_RISK_TYPES,
  GUIDANCE_RISK_SEVERITIES,
  GUIDANCE_RISK_STATUSES,
  GUIDANCE_RISK_INTERVENTIONS,
  GUIDANCE_INTRO_STATUSES,
  GUIDANCE_TRACK_FAMILIES,
} from '@etra/validators';

/**
 * حراس مصدر لقاعدة بيانات الإرشاد:
 *
 * ١. مفردات `@etra/validators` تطابق أنواع `schema.prisma` — انحرافها يمرّ من
 *    الواجهة وzod ثم يُرفض في القاعدة برسالة غير مفهومة.
 * ٢. الفهارس الجزئية والقيود المكتوبة يدوياً موجودة في الهجرات — Prisma لا
 *    يعرفها، فهجرة مولَّدة لاحقاً قد تُسقطها بصمت، ومعها يسقط «منشور واحد لكل
 *    مسار» و«slug قابل للاستعمال بعد الحذف».
 */

const API_ROOT = join(__dirname, '..', '..', '..');
const schema = readFileSync(join(API_ROOT, 'prisma', 'schema.prisma'), 'utf8');

function prismaEnum(name: string): string[] {
  const match = new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(schema);
  if (!match) throw new Error(`enum ${name} غير موجود في schema.prisma`);
  return match[1]!
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, '').trim())
    .filter((line) => /^[A-Z_]+$/.test(line));
}

describe('مفردات الإرشاد متطابقة بين المخطط والتحقق المشترك', () => {
  it.each([
    ['GuidanceMentorStatus', GUIDANCE_MENTOR_STATUSES],
    ['GuidanceAssignmentStatus', ['ACTIVE', 'ENDED']],
    ['GuidanceContentStatus', GUIDANCE_CONTENT_STATUSES],
    ['GuidanceTrackFamily', GUIDANCE_TRACK_FAMILIES],
    ['GuidanceEvidenceType', GUIDANCE_EVIDENCE_TYPES],
    ['GuidanceQuestionKind', GUIDANCE_QUESTION_KINDS],
    ['GuidanceAttemptStatus', GUIDANCE_ATTEMPT_STATUSES],
    ['GuidanceAttemptStage', GUIDANCE_ATTEMPT_STAGES],
    ['GuidanceIntroStatus', GUIDANCE_INTRO_STATUSES],
    ['GuidanceIntroOutcome', GUIDANCE_INTRO_OUTCOMES],
    ['GuidancePackageTier', GUIDANCE_PACKAGE_TIERS],
    ['GuidanceEnrollmentStatus', GUIDANCE_ENROLLMENT_STATUSES],
    ['GuidanceSessionStatus', GUIDANCE_SESSION_STATUSES],
    ['GuidanceSessionPurpose', GUIDANCE_SESSION_PURPOSES],
    ['GuidancePlanStatus', GUIDANCE_PLAN_STATUSES],
    ['GuidanceMilestoneStatus', GUIDANCE_MILESTONE_STATUSES],
    ['GuidanceAppealStatus', GUIDANCE_APPEAL_STATUSES],
    ['GuidanceProjectStatus', GUIDANCE_PROJECT_STATUSES],
    ['GuidanceCertificateKind', GUIDANCE_CERTIFICATE_KINDS],
    ['GuidanceInquiryStatus', GUIDANCE_INQUIRY_STATUSES],
    ['GuidanceInquiryMessageKind', GUIDANCE_INQUIRY_MESSAGE_KINDS],
    ['GuidanceRiskType', GUIDANCE_RISK_TYPES],
    ['GuidanceRiskSeverity', GUIDANCE_RISK_SEVERITIES],
    ['GuidanceRiskStatus', GUIDANCE_RISK_STATUSES],
    ['GuidanceRiskIntervention', GUIDANCE_RISK_INTERVENTIONS],
  ] as const)('%s', (name, values) => {
    expect(prismaEnum(name)).toEqual([...values]);
  });
});

describe('ما لا يعبّر عنه Prisma باقٍ في الهجرات', () => {
  const migrationsDir = join(API_ROOT, 'prisma', 'migrations');
  const allSql = readdirSync(migrationsDir)
    .filter((name) => !name.endsWith('.toml'))
    .map((name) => {
      try {
        return readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8');
      } catch {
        return '';
      }
    })
    .join('\n');

  it.each([
    'guidance_mentor_assignments_one_active',
    'guidance_mentor_assignments_ended',
    'guidance_mentor_assignments_reason_length',
    'guidance_mentors_capacity',
    'guidance_mentors_has_family',
    'guidance_tracks_slug_active_key',
    'guidance_skills_slug_active_key',
    'guidance_track_versions_one_published',
    'guidance_track_versions_one_open',
    'guidance_skill_prerequisites_not_self',
    'guidance_rubric_criteria_weight_range',
    'guidance_assessment_attempts_one_in_progress',
    'guidance_questions_skill_matches_kind',
    'guidance_assessment_attempts_completed_consistent',
    'guidance_intro_bookings_slot_taken',
    'guidance_intro_bookings_one_open',
    'guidance_intro_bookings_one_completed',
    'guidance_intro_slots_fifteen_minutes',
    'guidance_packages_slug_live',
    'guidance_package_versions_one_published',
    'guidance_package_versions_one_draft',
    'guidance_enrollments_one_live',
    'guidance_ledger_one_settlement',
    'guidance_waitlist_one_waiting',
    'guidance_balances_within_granted',
    'guidance_ledger_reservation_link',
    'guidance_enrollments_paid_beyond_pending',
    'guidance_sessions_slot_taken',
    'guidance_sessions_one_open',
    'guidance_sessions_completed_summary',
    'guidance_submissions_one_pending',
    'guidance_submissions_immutable',
    'guidance_plans_one_active',
    'guidance_plans_one_open',
    'guidance_plan_items_frozen',
    'guidance_review_appeals_one_open',
    'guidance_milestone_progress_attempts',
    'guidance_milestone_progress_passed',
    'guidance_skill_evidence_level',
    'guidance_review_appeals_resolved',
    'guidance_progress_events_append_only',
    'guidance_submissions_target_v2',
    'guidance_submissions_project_attempt',
    'guidance_projects_passed',
    'guidance_projects_defense',
    'guidance_projects_defense_stage',
    'guidance_certificate_number_seq',
    'guidance_certificates_revoked',
    'guidance_certificates_identity',
    'guidance_inquiries_clock',
    'guidance_inquiries_closed',
    'guidance_inquiries_first_reply',
    'guidance_inquiry_messages_append_only',
    'guidance_risk_flags_one_open',
    'guidance_risk_flags_resolution',
    'guidance_evidence_files_size',
    'guidance_evidence_files_attached',
    'guidance_evidence_files_frozen',
  ])('%s', (name) => {
    expect(allSql).toContain(`"${name}"`);
    // لا هجرة لاحقة تُسقطه
    expect(allSql).not.toMatch(new RegExp(`DROP (INDEX|CONSTRAINT)[^;]*"${name}"`));
  });

  it('لا فهرس slug فريد كامل على الجداول ذات الحذف الناعم', () => {
    expect(schema).not.toMatch(/model GuidanceTrack \{[^}]*slug\s+String\s+@unique/);
    expect(schema).not.toMatch(/model GuidanceSkill \{[^}]*slug\s+String\s+@unique/);
  });
});
