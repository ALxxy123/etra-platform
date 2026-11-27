import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { riyadhDate, shiftDate, streakSummary } from './learning-activity';

function activityFor(studentId: string | null, start: Date | null, now: Date) {
  const since = (column: Prisma.Sql) => start ? Prisma.sql`AND ${column} >= ${start}` : Prisma.empty;
  const learner = (column: Prisma.Sql) => studentId ? Prisma.sql`AND ${column} = ${studentId}::uuid` : Prisma.empty;
  const studentFilter = learner(Prisma.sql`p."studentId"`);
  const labFilter = learner(Prisma.sql`p."userId"`);
  return Prisma.sql`
    SELECT p."studentId", p."completedAt" AS occurred FROM "lesson_progress" p
    WHERE p."status" = 'COMPLETED' AND p."completedAt" <= ${now}
      ${studentFilter} ${since(Prisma.sql`p."completedAt"`)}
    UNION ALL
    SELECT p."studentId", p."submittedAt" AS occurred FROM "assignment_submissions" p
    WHERE p."status" IN ('SUBMITTED', 'REVIEWED', 'GRADED', 'RETURNED') AND p."submittedAt" <= ${now}
      ${studentFilter} ${since(Prisma.sql`p."submittedAt"`)}
    UNION ALL
    SELECT p."studentId", s."startAt" AS occurred FROM "session_participants" p
    JOIN "live_sessions" s ON s.id = p."sessionId"
    WHERE p."attended" = true AND s."deletedAt" IS NULL AND s."startAt" <= ${now}
      ${studentFilter} ${since(Prisma.sql`s."startAt"`)}
    UNION ALL
    SELECT p."userId", p."submittedAt" FROM "network_lab_attempts" p
    WHERE NOT p."preview" AND p."passed" = true AND p."submittedAt" <= ${now}
      ${labFilter} ${since(Prisma.sql`p."submittedAt"`)}
    UNION ALL
    SELECT p."userId", p."firstPassedAt" FROM "network_live_attempts" p
    WHERE NOT p."preview" AND p."firstPassedAt" <= ${now}
      ${labFilter} ${since(Prisma.sql`p."firstPassedAt"`)}
    UNION ALL
    SELECT p."userId", p."submittedAt" FROM "guidance_lab_attempts" p
    WHERE p."passed" = true AND p."reviewedAt" <= ${now} AND p."submittedAt" <= ${now}
      ${labFilter} ${since(Prisma.sql`p."submittedAt"`)}
  `;
}

@Injectable()
export class LearningActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(studentId: string, now = new Date()) {
    const today = riyadhDate(now);
    const since = shiftDate(today, -6);
    // Riyadh has no daylight-saving shift. Timestamps in the database are UTC.
    const weekStart = new Date(`${since}T00:00:00+03:00`);
    const [me, dates, ranks] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: studentId }, select: { learningLeaderboardOptIn: true },
      }),
      this.prisma.$queryRaw<{ day: string }[]>`
        SELECT DISTINCT ((a.occurred AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Riyadh')::date)::text AS day
        FROM (${activityFor(studentId, null, now)}) a
      `,
      this.prisma.$queryRaw<{ studentId: string; days: number; rank: number }[]>`
        WITH totals AS (
          SELECT a."studentId", COUNT(DISTINCT (a.occurred AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Riyadh')::date)::int AS days
          FROM (${activityFor(null, weekStart, now)}) a
          JOIN "users" u ON u.id = a."studentId"
          WHERE u."learningLeaderboardOptIn" = true AND u."status" = 'ACTIVE' AND u."role" = 'STUDENT' AND u."deletedAt" IS NULL
          GROUP BY a."studentId"
        ), ranked AS (
          SELECT *, (DENSE_RANK() OVER (ORDER BY days DESC))::int AS rank,
            ROW_NUMBER() OVER (ORDER BY days DESC, "studentId") AS position FROM totals
        )
        SELECT "studentId", days, rank FROM ranked
        WHERE position <= 20 OR "studentId" = ${studentId}::uuid
        ORDER BY position
      `,
    ]);
    return {
      ...streakSummary(dates.map(({ day }) => day), today),
      optedIn: me.learningLeaderboardOptIn,
      myRank: ranks.find((row) => row.studentId === studentId)?.rank ?? null,
      leaders: ranks.slice(0, 20).map(({ studentId: id, days, rank }) => ({
        alias: `متعلّم ${createHash('sha256').update(id).digest('hex').slice(0, 10).toUpperCase()}`,
        days, rank, mine: id === studentId,
      })),
    };
  }

  async setOptIn(studentId: string, optedIn: boolean) {
    await this.prisma.user.update({ where: { id: studentId }, data: { learningLeaderboardOptIn: optedIn } });
    return { optedIn };
  }
}
