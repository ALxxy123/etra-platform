import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { AMBASSADOR_GROUP_THREAD_ID } from './ambassador-chat.rules';
import { riyadhDayWindow } from './ambassador-program';
import type { AmbassadorPerformanceQueryDto } from './dto/ambassador.dto';

const PAGE_SIZE = 20;
const ORDER = {
  sales: Prisma.sql`sales DESC, revenue DESC, messages DESC`,
  revenue: Prisma.sql`revenue DESC, sales DESC`,
  messages: Prisma.sql`messages DESC, "activeDays" DESC, sales DESC`,
  recent: Prisma.sql`"lastActivityAt" DESC NULLS LAST, sales DESC`,
};

type PerformanceSummary = {
  sales: number;
  revenue: number;
  voided: number;
  messages: number;
  engaged: number;
  members: number;
  needsReply: number;
  previousSales: number;
  previousRevenue: number;
  previousMessages: number;
  previousEngaged: number;
};

type PerformanceMember = {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  code: string;
  active: boolean;
  sales: number;
  revenue: number;
  voided: number;
  messages: number;
  activeDays: number;
  previousSales: number;
  previousMessages: number;
  lastActivityAt: string | null;
  inboxThreadId: string | null;
  needsReply: boolean;
};

type Day = { day: string; sales: number; messages: number };
type ReportRow = {
  summary: PerformanceSummary;
  items: PerformanceMember[];
  trend: Day[];
  total: number;
  page: number;
  totalPages: number;
};

@Injectable()
export class AmbassadorPerformanceService {
  constructor(private readonly prisma: PrismaService) {}

  async report(query: AmbassadorPerformanceQueryDto, now = new Date()) {
    const days = Number(query.days);
    const { dayKeys, ...period } = riyadhDayWindow(days, now);
    const { start, through, previousStart, previousThrough } = period;
    const search = query.search ? Prisma.sql`AND (
      strpos(lower("fullName"), lower(${query.search})) > 0 OR
      strpos(lower(email), lower(${query.search})) > 0 OR
      strpos(lower(code), lower(${query.search})) > 0
    )` : Prisma.empty;
    const memberFilter = query.membership === 'all'
      ? Prisma.empty : Prisma.sql`AND active = ${query.membership === 'active'}`;
    const activityFilter = {
      all: Prisma.empty,
      engaged: Prisma.sql`AND (sales > 0 OR messages > 0)`,
      quiet: Prisma.sql`AND sales = 0 AND messages = 0`,
      'needs-reply': Prisma.sql`AND "needsReply"`,
    }[query.activity];

    // A single snapshot keeps the program totals, timeline, and member rows consistent.
    // The members CTE follows ADMITTED_PROFILE and excludes deleted accounts and profiles.
    const [result] = await this.prisma.$queryRaw<ReportRow[]>`
      WITH limits AS (
        SELECT ${start.toISOString()}::timestamptz AT TIME ZONE 'UTC' AS starts_at,
          ${through.toISOString()}::timestamptz AT TIME ZONE 'UTC' AS through_at,
          ${previousStart.toISOString()}::timestamptz AT TIME ZONE 'UTC' AS prior_start,
          ${previousThrough.toISOString()}::timestamptz AT TIME ZONE 'UTC' AS prior_through
      ), members AS (
        SELECT p.id, p."userId", p.code, u."fullName", u.email, u."avatarUrl",
          (p."isActive" AND u.status = 'ACTIVE') AS active,
          t.id AS "inboxThreadId", COALESCE(t."needsReply", false) AS "needsReply"
        FROM ambassador_profiles p
        JOIN users u ON u.id = p."userId"
        LEFT JOIN ambassador_chat_threads t
          ON t."ambassadorUserId" = u.id AND t.kind = 'DIRECT' AND t."lastMessageAt" IS NOT NULL
        WHERE p."deletedAt" IS NULL AND u."deletedAt" IS NULL
          AND (u.role = 'AMBASSADOR' OR (u.role IN ('STUDENT', 'MENTOR') AND EXISTS (
            SELECT 1 FROM ambassador_applications a WHERE a."userId" = u.id AND a.status = 'APPROVED'
          )))
      ), events AS (
        SELECT m.id, s."paidAt" AS happened_at,
          (s.status = 'ACTIVE')::int AS sales,
          (s.status = 'VOIDED')::int AS voided,
          CASE WHEN s.status = 'ACTIVE' THEN s.amount ELSE 0 END AS revenue,
          0 AS messages
        FROM members m JOIN ambassador_sales s ON s."ambassadorId" = m.id CROSS JOIN limits l
        WHERE s."paidAt" >= l.prior_start AND s."paidAt" < l.through_at
          AND (s."paidAt" >= l.starts_at OR s."paidAt" < l.prior_through)
        UNION ALL
        SELECT m.id, c."createdAt", 0, 0, 0, 1
        FROM members m JOIN ambassador_chat_messages c ON c."senderId" = m."userId" CROSS JOIN limits l
        WHERE c."threadId" = ${AMBASSADOR_GROUP_THREAD_ID}::uuid AND c."senderKind" = 'AMBASSADOR'
          AND c."hiddenAt" IS NULL AND c."deletedAt" IS NULL
          AND c."createdAt" >= l.prior_start AND c."createdAt" < l.through_at
          AND (c."createdAt" >= l.starts_at OR c."createdAt" < l.prior_through)
      ), activity AS (
        SELECT events.*, happened_at >= limits.starts_at AS current_period,
          ((happened_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Riyadh')::date AS day
        FROM events CROSS JOIN limits
      ), rollup AS (
        SELECT id, SUM(sales) FILTER (WHERE current_period) AS sales,
          SUM(revenue) FILTER (WHERE current_period) AS revenue,
          SUM(voided) FILTER (WHERE current_period) AS voided,
          SUM(messages) FILTER (WHERE current_period) AS messages,
          COUNT(DISTINCT day) FILTER (WHERE current_period AND messages > 0) AS active_days,
          MAX(happened_at) FILTER (WHERE current_period AND (sales > 0 OR messages > 0)) AS last_activity,
          SUM(sales) FILTER (WHERE NOT current_period) AS previous_sales,
          SUM(revenue) FILTER (WHERE NOT current_period) AS previous_revenue,
          SUM(messages) FILTER (WHERE NOT current_period) AS previous_messages
        FROM activity GROUP BY id
      ), metrics AS (
        SELECT m.id, m.code, m."fullName", m.email, m."avatarUrl", m.active, m."inboxThreadId", m."needsReply",
          COALESCE(r.sales, 0) AS sales, COALESCE(r.revenue, 0) AS revenue,
          COALESCE(r.voided, 0) AS voided, COALESCE(r.messages, 0) AS messages,
          COALESCE(r.active_days, 0) AS "activeDays", r.last_activity AT TIME ZONE 'UTC' AS "lastActivityAt",
          COALESCE(r.previous_sales, 0) AS "previousSales", COALESCE(r.previous_revenue, 0) AS "previousRevenue",
          COALESCE(r.previous_messages, 0) AS "previousMessages"
        FROM members m LEFT JOIN rollup r ON r.id = m.id
      ), summary AS (
        SELECT COALESCE(SUM(sales), 0) AS sales, COALESCE(SUM(revenue), 0) AS revenue,
          COALESCE(SUM(voided), 0) AS voided, COALESCE(SUM(messages), 0) AS messages,
          COUNT(*) FILTER (WHERE sales > 0 OR messages > 0) AS engaged,
          COUNT(*) AS members, COUNT(*) FILTER (WHERE "needsReply") AS "needsReply",
          COALESCE(SUM("previousSales"), 0) AS "previousSales", COALESCE(SUM("previousRevenue"), 0) AS "previousRevenue",
          COALESCE(SUM("previousMessages"), 0) AS "previousMessages",
          COUNT(*) FILTER (WHERE "previousSales" > 0 OR "previousMessages" > 0) AS "previousEngaged"
        FROM metrics
      ), filtered AS (
        SELECT * FROM metrics WHERE true ${search} ${memberFilter} ${activityFilter}
      ), bounds AS (
        SELECT COUNT(*)::int AS total, GREATEST(1, CEIL(COUNT(*)::numeric / ${PAGE_SIZE})::int) AS "totalPages"
        FROM filtered
      ), page_info AS (
        SELECT *, LEAST(${query.page}::int, "totalPages") AS page FROM bounds
      ), ranked AS (
        SELECT *, ROW_NUMBER() OVER (ORDER BY ${ORDER[query.sort]}, id) AS position
        FROM filtered
      ), daily AS (
        SELECT day, SUM(sales) AS sales, SUM(messages) AS messages
        FROM activity WHERE current_period GROUP BY day
      )
      SELECT p.total, p."totalPages", p.page,
        (SELECT to_jsonb(s) FROM summary s) AS summary,
        COALESCE((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.day) FROM daily d), '[]'::jsonb) AS trend,
        COALESCE((SELECT jsonb_agg(to_jsonb(r) - 'position' - 'previousRevenue' ORDER BY r.position)
          FROM ranked r WHERE r.position > (p.page - 1) * ${PAGE_SIZE} AND r.position <= p.page * ${PAGE_SIZE}), '[]'::jsonb) AS items
      FROM page_info p`;

    if (!result) throw new InternalServerErrorException('تعذّر تحميل تقرير السفراء');
    const trendByDay = new Map(result.trend.map((entry) => [entry.day, entry]));
    return {
      ...result,
      period: { days, ...period },
      trend: dayKeys.map((day) => trendByDay.get(day) ?? { day, sales: 0, messages: 0 }),
    };
  }
}
