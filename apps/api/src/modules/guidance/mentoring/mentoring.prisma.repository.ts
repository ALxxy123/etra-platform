import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  guidanceMentorEligibilitySchema,
  type CreateGuidanceMentorInput,
  type UpdateGuidanceMentorInput,
  type GuidanceMatchingRequirements,
  type GuidanceMentorEligibility,
} from "@etra/validators";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { GuidanceEntitlementLedger } from "../packages/entitlement-ledger.service";
import { PAID_LIVE_STATUSES } from "../packages/package-rules";
import { releaseOpenSessionsInTx } from "../sessions/open-sessions";
import { assignmentNotifications } from "./mentoring-notifications";
import { evaluateMentor } from "./matching";
import { occupyingMentorAssignments } from './mentor-capacity';
import type { MentorForMatch } from "./matching";
import type {
  AssignResult,
  GuidanceMentoringRepository,
  MatchSubject,
  MentorCandidate,
  MentorRecord,
  MentorStudentRow,
  QueueRow,
} from "./mentoring.repository";

type Tx = Prisma.TransactionClient;
const lock = (tx: Tx, key: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

const mentorSelect = (now = new Date()) => ({
  id: true,
  userId: true,
  status: true,
  families: true,
  maxActive: true,
  bio: true,
  eligibility: true,
  user: { select: { fullName: true, email: true } },
  tracks: { select: { maxActive: true, track: { select: { id: true, title: true } } } },
  assignments: { where: occupyingMentorAssignments(now), select: { enrollment: { select: { trackId: true } } } },
  _count: { select: { assignments: { where: occupyingMentorAssignments(now) } } },
} satisfies Prisma.GuidanceMentorSelect);

type MentorRow = Prisma.GuidanceMentorGetPayload<{
  select: ReturnType<typeof mentorSelect>;
}>;

const toMentor = (row: MentorRow): MentorRecord => ({
  id: row.id,
  userId: row.userId,
  fullName: row.user.fullName,
  email: row.user.email,
  status: row.status,
  families: row.families,
  tracks: row.tracks.map((t) => ({ ...t.track, maxActive: t.maxActive, active: row.assignments.filter((a) => a.enrollment.trackId === t.track.id).length })),
  maxActive: row.maxActive,
  active: row._count.assignments,
  bio: row.bio,
  eligibility: guidanceMentorEligibilitySchema.safeParse(row.eligibility)
    .success
    ? guidanceMentorEligibilitySchema.parse(row.eligibility)
    : null,
});

const ENROLLMENT_SELECT = {
  id: true,
  status: true,
  paidAt: true,
  userId: true,
  assessmentResultId: true,
  trackVersion: {
    select: {
      levels: {
        select: { key: true, title: true },
        orderBy: { position: "asc" as const },
      },
    },
  },
  user: { select: { id: true, fullName: true } },
  track: { select: { id: true, title: true, family: true } },
  package: { select: { name: true, tier: true } },
  assignments: {
    where: { status: "ACTIVE" },
    select: {
      mentor: { select: { id: true, user: { select: { fullName: true } } } },
    },
    take: 1,
  },
} satisfies Prisma.GuidanceEnrollmentSelect;

type EnrollmentRow = Prisma.GuidanceEnrollmentGetPayload<{
  select: typeof ENROLLMENT_SELECT;
}>;

const toQueueRow = (row: EnrollmentRow): QueueRow => {
  const current = row.assignments[0]?.mentor;
  return {
    enrollmentId: row.id,
    status: row.status,
    paidAt: row.paidAt,
    student: row.user,
    track: row.track,
    package: row.package,
    mentor: current
      ? { id: current.id, fullName: current.user.fullName }
      : null,
  };
};

const BRIEF_SELECT = {
  createdAt: true,
  recommendedLevelKey: true,
  brief: true,
} as const;

@Injectable()
export class GuidanceMentoringPrismaRepository implements GuidanceMentoringRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: GuidanceEntitlementLedger,
  ) {}

  async listMentors(): Promise<MentorRecord[]> {
    const rows = await this.prisma.guidanceMentor.findMany({
      select: mentorSelect(),
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toMentor);
  }

  async findMentor(id: string): Promise<MentorRecord | null> {
    const row = await this.prisma.guidanceMentor.findUnique({
      where: { id },
      select: mentorSelect(),
    });
    return row ? toMentor(row) : null;
  }

  mentorCandidates(query: string): Promise<MentorCandidate[]> {
    const q = query.trim();
    return this.prisma.user.findMany({
      where: {
        role: "MENTOR",
        status: "ACTIVE",
        deletedAt: null,
        guidanceMentor: null,
        ...(q
          ? {
              OR: [
                { fullName: { contains: q, mode: "insensitive" } },
                { email: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: { id: true, fullName: true, email: true, avatarUrl: true },
      orderBy: { fullName: "asc" },
      take: 60,
    });
  }

  private async tracksExist(tx: Tx, trackIds: string[]): Promise<boolean> {
    if (trackIds.length === 0) return true;
    const found = await tx.guidanceTrack.count({
      where: { id: { in: trackIds }, deletedAt: null },
    });
    return found === new Set(trackIds).size;
  }

  private async validEligibility(
    tx: Tx,
    eligibility: GuidanceMentorEligibility | null | undefined,
    trackIds: string[],
  ) {
    if (!eligibility) return true;
    for (const declaration of eligibility.tracks) {
      if (!trackIds.includes(declaration.trackId)) return false;
      const levels = await tx.guidanceTrackLevel.findMany({
        where: {
          version: { trackId: declaration.trackId },
          key: { in: declaration.levelKeys },
        },
        select: { key: true },
      });
      if (
        declaration.levelKeys.some((key) => !levels.some((l) => l.key === key))
      )
        return false;
    }
    return true;
  }

  async createMentor(input: CreateGuidanceMentorInput, actorId: string) {
    type Created =
      | { ok: true; id: string }
      | { ok: false; error: "EXISTS" | "NOT_MENTOR" | "UNKNOWN_TRACK" };
    let created: Created;
    try {
      created = await this.prisma.$transaction(async (tx): Promise<Created> => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
        const user = await tx.user.findFirst({
          where: { id: input.userId, deletedAt: null, status: "ACTIVE" },
          select: { role: true, guidanceMentor: { select: { id: true } } },
        });
        if (!user || user.role !== "MENTOR")
          return { ok: false, error: "NOT_MENTOR" };
        if (user.guidanceMentor) return { ok: false, error: "EXISTS" };
        if (
          !(await this.tracksExist(tx, input.trackIds)) ||
          input.trackCapacities?.some((t) => !input.trackIds.includes(t.trackId)) ||
          !(await this.validEligibility(tx, input.eligibility, input.trackIds))
        )
          return { ok: false, error: "UNKNOWN_TRACK" };
        const row = await tx.guidanceMentor.create({
          data: {
            userId: input.userId,
            families: input.families,
            maxActive: input.maxActive,
            bio: input.bio ?? null,
            eligibility: input.eligibility
              ? (input.eligibility as Prisma.InputJsonValue)
              : Prisma.DbNull,
            createdById: actorId,
            tracks: {
              create: [...new Set(input.trackIds)].map((trackId) => ({
                trackId,
                maxActive: input.trackCapacities?.find((t) => t.trackId === trackId)?.maxActive ?? null,
              })),
            },
          },
          select: { id: true },
        });
        await tx.guidanceAudit.create({
          data: {
            actorId,
            action: "mentor.create",
            entityType: "GuidanceMentor",
            entityId: row.id,
            metadata: input as Prisma.InputJsonValue,
          },
        });
        return { ok: true, id: row.id };
      });
    } catch (error) {
      // طلبان متزامنان لضمّ المرشد نفسه: القيد الفريد على userId يحسم.
      if ((error as { code?: string }).code === "P2002") return "EXISTS";
      throw error;
    }
    return created.ok ? (await this.findMentor(created.id))! : created.error;
  }

  async updateMentor(
    id: string,
    input: UpdateGuidanceMentorInput,
    actorId: string,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lock(tx, `guidance-mentor-capacity:${id}`);
      const exists = await tx.guidanceMentor.findUnique({
        where: { id },
        select: {
          id: true,
          eligibility: true,
          tracks: { select: { trackId: true, maxActive: true } },
        },
      });
      if (!exists) return "NOT_FOUND" as const;
      if (
        input.maxActive !== undefined &&
        input.maxActive <
          (await tx.guidanceMentorAssignment.count({
            where: { mentorId: id, ...occupyingMentorAssignments() },
          }))
      )
        return "CAPACITY_OCCUPIED" as const;
      if (input.trackIds && !(await this.tracksExist(tx, input.trackIds)))
        return "UNKNOWN_TRACK" as const;
      const trackIds = input.trackIds ?? exists.tracks.map((t) => t.trackId);
      if (input.trackCapacities?.some((t) => !trackIds.includes(t.trackId))) return "UNKNOWN_TRACK" as const;
      const occupied = await tx.guidanceMentorAssignment.findMany({
        where: { mentorId: id, ...occupyingMentorAssignments() },
        select: { enrollment: { select: { trackId: true } } },
      });
      for (const cap of input.trackCapacities ?? []) {
        if (cap.maxActive !== null && occupied.filter((a) => a.enrollment.trackId === cap.trackId).length > cap.maxActive)
          return "CAPACITY_OCCUPIED" as const;
      }
      const declaration =
        input.eligibility === undefined
          ? guidanceMentorEligibilitySchema.safeParse(exists.eligibility)
          : guidanceMentorEligibilitySchema.safeParse(input.eligibility);
      if (
        declaration.success &&
        !(await this.validEligibility(
          tx,
          declaration.data,
          input.trackIds ?? exists.tracks.map((t) => t.trackId),
        ))
      )
        return "UNKNOWN_TRACK" as const;
      await tx.guidanceMentor.update({
        where: { id },
        data: {
          ...(input.families ? { families: input.families } : {}),
          ...(input.maxActive !== undefined
            ? { maxActive: input.maxActive }
            : {}),
          ...(input.bio !== undefined ? { bio: input.bio || null } : {}),
          ...(input.status ? { status: input.status } : {}),
          ...(input.eligibility !== undefined
            ? {
                eligibility: input.eligibility
                  ? (input.eligibility as Prisma.InputJsonValue)
                  : Prisma.DbNull,
              }
            : {}),
        },
      });
      if (input.trackIds || input.trackCapacities) {
        await tx.guidanceMentorTrack.deleteMany({ where: { mentorId: id, trackId: { notIn: trackIds } } });
        for (const trackId of new Set(trackIds)) {
          const cap = input.trackCapacities?.find((t) => t.trackId === trackId);
          await tx.guidanceMentorTrack.upsert({
            where: { mentorId_trackId: { mentorId: id, trackId } },
            create: { mentorId: id, trackId, maxActive: cap?.maxActive ?? null },
            update: cap ? { maxActive: cap.maxActive } : {},
          });
        }
      }
      await tx.guidanceAudit.create({
        data: {
          actorId,
          action: "mentor.update",
          entityType: "GuidanceMentor",
          entityId: id,
          metadata: input as Prisma.InputJsonValue,
        },
      });
      return "ok" as const;
    });
    return result === "ok" ? (await this.findMentor(id))! : result;
  }

  async matchingQueue(): Promise<QueueRow[]> {
    // من ينتظر مرشداً، ثم من له اشتراك حيّ بلا تعيين نشط (انتهى تعيينه).
    const rows = await this.prisma.guidanceEnrollment.findMany({
      where: {
        OR: [
          { status: "PENDING_MATCH" },
          {
            status: { in: ["DIAGNOSIS", "ACTIVE", "PAUSED"] },
            assignments: { none: { status: "ACTIVE" } },
          },
        ],
      },
      select: ENROLLMENT_SELECT,
      orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
      take: 200,
    });
    return rows.map(toQueueRow);
  }

  private resolveBrief(id: string | null, userId: string, trackId: string) {
    return this.prisma.guidanceAssessmentResult.findFirst({
      where: { ...(id ? { id } : {}), userId, trackVersion: { trackId } },
      orderBy: { createdAt: "desc" },
      select: BRIEF_SELECT,
    });
  }

  async matchSubject(enrollmentId: string): Promise<MatchSubject | null> {
    const row = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: ENROLLMENT_SELECT,
    });
    if (!row) return null;
    const brief = await this.resolveBrief(
      row.assessmentResultId,
      row.userId,
      row.track.id,
    );
    return { ...toQueueRow(row), brief, levels: row.trackVersion.levels };
  }

  async mentorsForMatching(): Promise<MentorForMatch[]> {
    const rows = await this.prisma.guidanceMentor.findMany({
      where: {
        status: { not: "RETIRED" },
        user: { status: "ACTIVE", role: "MENTOR", deletedAt: null },
      },
      select: {
        id: true,
        userId: true,
        status: true,
        families: true,
        eligibility: true,
        maxActive: true,
        user: { select: { fullName: true } },
        tracks: { select: { trackId: true, maxActive: true } },
        assignments: { where: occupyingMentorAssignments(), select: { enrollment: { select: { trackId: true } } } },
        _count: { select: { assignments: { where: occupyingMentorAssignments() } } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      fullName: r.user.fullName,
      status: r.status,
      families: r.families,
      trackIds: r.tracks.map((t) => t.trackId),
      trackCapacities: r.tracks.map((t) => ({ ...t, active: r.assignments.filter((a) => a.enrollment.trackId === t.trackId).length })),
      maxActive: r.maxActive,
      active: r._count.assignments,
      eligibility: r.eligibility,
    }));
  }

  async assign(input: {
    enrollmentId: string;
    mentorId: string;
    replaceMentorId: string | null;
    reason: string;
    actorId: string;
    requirements: GuidanceMatchingRequirements;
  }): Promise<AssignResult> {
    try {
      return await this.prisma.$transaction(
        async (tx): Promise<AssignResult> => {
          // قفل المرشد أولاً (السعة)، ثم صفّ الاشتراك — الترتيب ثابت فلا تشابك.
          await lock(tx, `guidance-mentor-capacity:${input.mentorId}`);
          const enrollments = await tx.$queryRaw<
            { id: string; status: string }[]
          >`
          SELECT id, status::text AS status FROM guidance_enrollments WHERE id = ${input.enrollmentId}::uuid FOR UPDATE`;
          const enrollment = enrollments[0];
          if (!enrollment) return { ok: false, reason: "NOT_FOUND" };
          if (
            !(PAID_LIVE_STATUSES as readonly string[]).includes(
              enrollment.status,
            )
          )
            return { ok: false, reason: "NOT_ASSIGNABLE" };

          const mentor = await tx.guidanceMentor.findUnique({
            where: { id: input.mentorId },
            select: {
              status: true,
              maxActive: true,
              userId: true,
              families: true,
              eligibility: true,
              tracks: { select: { trackId: true, maxActive: true } },
              user: { select: { fullName: true } },
            },
          });
          if (!mentor || mentor.status !== "ACTIVE")
            return { ok: false, reason: "MENTOR_UNAVAILABLE" };
          // Serialize account eligibility edits while allowing recipient foreign-key KEY SHARE checks.
          // FOR UPDATE deadlocks opposite mentor swaps when each notifies the previous mentor.
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${mentor.userId}::uuid FOR NO KEY UPDATE`;
          const account = await tx.user.findFirst({
            where: {
              id: mentor.userId,
              status: "ACTIVE",
              role: "MENTOR",
              deletedAt: null,
            },
          });
          if (!account) return { ok: false, reason: "MENTOR_UNAVAILABLE" };
          const subject = await tx.guidanceEnrollment.findUniqueOrThrow({
            where: { id: input.enrollmentId },
            select: {
              userId: true,
              track: { select: { id: true, family: true } },
              trackVersion: { select: { levels: { select: { key: true } } } },
            },
          });
          if (subject.userId === mentor.userId)
            return { ok: false, reason: "INELIGIBLE" };
          const current = await tx.guidanceMentorAssignment.findFirst({
            where: { enrollmentId: input.enrollmentId, status: "ACTIVE" },
            select: {
              id: true,
              mentorId: true,
              mentor: { select: { userId: true } },
            },
          });
          if (current?.mentorId === input.mentorId)
            return { ok: false, reason: "SAME_MENTOR" };
          // ما رآه الأدمن لم يعد الواقع: تعيين متزامن سبقه.
          if ((current?.mentorId ?? null) !== input.replaceMentorId)
            return { ok: false, reason: "STALE" };
          const active = await tx.guidanceMentorAssignment.count({
            where: { mentorId: input.mentorId, ...occupyingMentorAssignments() },
          });
          if (active >= mentor.maxActive) return { ok: false, reason: "FULL" };
          const trackCap = mentor.tracks.find((t) => t.trackId === subject.track.id)?.maxActive;
          if (trackCap !== null && trackCap !== undefined) {
            const trackActive = await tx.guidanceMentorAssignment.count({
              where: { mentorId: input.mentorId, ...occupyingMentorAssignments(new Date(), subject.track.id) },
            });
            if (trackActive >= trackCap) return { ok: false, reason: "FULL" };
          }

          const now = new Date();
          const fit = evaluateMentor(
            {
              trackId: subject.track.id,
              family: subject.track.family,
              studentUserId: subject.userId,
              requirements: input.requirements,
              now,
            },
            {
              ...mentor,
              id: input.mentorId,
              fullName: mentor.user.fullName,
              active,
              trackIds: mentor.tracks.map((t) => t.trackId),
            },
          );
          if (
            !input.requirements ||
            !subject.trackVersion.levels.some(
              (l) => l.key === input.requirements.levelKey,
            ) ||
            !fit.eligible
          )
            return { ok: false, reason: "INELIGIBLE" };
          let releasedSessions = 0;
          if (current) {
            await tx.guidanceMentorAssignment.update({
              where: { id: current.id },
              data: {
                status: "ENDED",
                endedAt: now,
                endReason: input.reason,
                endedById: input.actorId,
              },
            });
            // الموعد المحجوز كان مع المرشد السابق: يُلغى ويعود رصيده للطالب.
            releasedSessions = await releaseOpenSessionsInTx(tx, this.ledger, {
              enrollmentId: input.enrollmentId,
              reason: "تغيّر المرشد المعيَّن",
              actorId: input.actorId,
            });
          }
          const assignment = await tx.guidanceMentorAssignment.create({
            data: {
              enrollmentId: input.enrollmentId,
              mentorId: input.mentorId,
              reason: input.reason,
              assignedById: input.actorId,
              startedAt: now,
            },
          });
          const updated = await tx.guidanceEnrollment.update({
            where: { id: input.enrollmentId },
            // أول تعيين ينقل «بانتظار التعيين» إلى التشخيص؛ التغيير لا يمسّ المرحلة.
            data:
              enrollment.status === "PENDING_MATCH"
                ? { status: "DIAGNOSIS" }
                : {},
            select: {
              userId: true,
              user: { select: { fullName: true } },
              track: { select: { title: true } },
              package: { select: { tier: true } },
            },
          });
          const result: Extract<AssignResult, { ok: true }> = {
            ok: true,
            assignmentId: assignment.id,
            studentUserId: updated.userId,
            studentName: updated.user.fullName,
            mentorUserId: mentor.userId,
            mentorName: mentor.user.fullName,
            trackTitle: updated.track.title,
            tier: updated.package.tier,
            previousMentorUserId: current?.mentor.userId ?? null,
          };
          await tx.guidanceAudit.create({
            data: {
              actorId: input.actorId,
              action: current
                ? "enrollment.mentor.reassign"
                : "enrollment.mentor.assign",
              entityType: "GuidanceEnrollment",
              entityId: input.enrollmentId,
              reason: input.reason,
              metadata: {
                mentorId: input.mentorId,
                reasons: fit.reasons,
                requirements: input.requirements,
                eligibility: mentor.eligibility,
                confirmedAt: now.toISOString(),
              },
            },
          });
          await tx.notification.createMany({
            data: assignmentNotifications(input.enrollmentId, result),
          });
          if (releasedSessions > 0) {
            await tx.notification.create({
              data: {
                userId: result.studentUserId,
                type: "SYSTEM",
                title: "أُلغيت جلستك المحجوزة مع مرشدك السابق",
                message:
                  "عاد رصيد الجلسة لباقتك. احجز موعداً مع مرشدك الجديد من «إرشادي».",
                data: { enrollmentId: input.enrollmentId },
                dedupeKey: `guidance-assignment:${assignment.id}:sessions-released:${result.studentUserId}`,
              },
            });
          }
          return result;
        },
      );
    } catch (error) {
      // تعيينان متزامنان للاشتراك نفسه بمرشدين مختلفين: الفهرس الجزئي يحسم.
      if ((error as { code?: string }).code === "P2002")
        return { ok: false, reason: "CONFLICT" };
      throw error;
    }
  }

  async mentorStudents(mentorUserId: string): Promise<MentorStudentRow[]> {
    const rows = await this.prisma.guidanceMentorAssignment.findMany({
      where: { mentor: { userId: mentorUserId }, status: "ACTIVE" },
      orderBy: { startedAt: "desc" },
      select: {
        id: true,
        startedAt: true,
        enrollment: {
          select: {
            id: true,
            status: true,
            userId: true,
            assessmentResultId: true,
            user: { select: { id: true, fullName: true, email: true } },
            track: { select: { id: true, title: true } },
            package: { select: { name: true, tier: true } },
          },
        },
      },
    });
    return Promise.all(
      rows.map(async (r) => ({
        assignmentId: r.id,
        startedAt: r.startedAt,
        enrollmentId: r.enrollment.id,
        status: r.enrollment.status,
        student: r.enrollment.user,
        track: r.enrollment.track,
        package: r.enrollment.package,
        brief: await this.resolveBrief(
          r.enrollment.assessmentResultId,
          r.enrollment.userId,
          r.enrollment.track.id,
        ),
      })),
    );
  }
}
