import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma/prisma.service';

export type FunnelDays = 7 | 30 | 90;
const paidSteps = ['course_viewed', 'checkout_started', 'purchase_completed'] as const;
const freeSteps = ['course_viewed', 'free_enrollment'] as const;
type Funnel = {
  status: 'ready'; days: FunnelDays; asOf: string;
  steps: { event: string; count: number }[];
};

export function parseFunnelCounts(raw: unknown, events: readonly string[]) {
  if (!raw || typeof raw !== 'object' || !('results' in raw) || !Array.isArray(raw.results)) {
    throw new Error('Invalid funnel response');
  }
  const results = raw.results;
  if (!results.length) return events.map((event) => ({ event, count: 0 }));
  if (results.length !== events.length) throw new Error('Incomplete funnel response');
  let previous = Number.MAX_SAFE_INTEGER;
  return events.map((event, order) => {
    const matches = results.filter((row: { order?: number } | null) => row?.order === order);
    const count: unknown = matches[0]?.count;
    if (matches.length !== 1 || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > previous) {
      throw new Error('Invalid funnel count');
    }
    previous = count;
    return { event, count };
  });
}

@Injectable()
export class BootcampFunnelService {
  private readonly cache = new Map<string, { until: number; result: Promise<Funnel> }>();

  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async funnel(courseId: string, days: FunnelDays) {
    const course = await this.prisma.course.findFirst({
      where: { id: courseId, kind: 'BOOTCAMP', deletedAt: null }, select: { isFree: true },
    });
    if (!course) throw new NotFoundException('المعسكر غير موجود.');
    const project = this.config.get<string>('POSTHOG_PROJECT_ID')?.trim();
    const token = this.config.get<string>('POSTHOG_QUERY_KEY')?.trim();
    const region = this.config.get<string>('POSTHOG_REGION')?.trim() || 'eu';
    if (!project || !/^\d{1,16}$/.test(project) || !token || !['eu', 'us'].includes(region)) {
      return { status: 'not_configured' } as const;
    }
    const key = `${courseId}:${course.isFree}:${days}`;
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.result;
    if (this.cache.size >= 200) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
    const result = this.query({ courseId, days, project, token, region, free: course.isFree });
    this.cache.set(key, { until: Date.now() + 120_000, result });
    try {
      return await result;
    } catch (error) {
      if (this.cache.get(key)?.result === result) this.cache.delete(key);
      throw error;
    }
  }

  private async query(input: {
    courseId: string; days: FunnelDays; project: string; token: string; region: string; free: boolean;
  }): Promise<Funnel> {
    const events = input.free ? freeSteps : paidSteps;
    try {
      const response = await fetch(`https://${input.region}.posthog.com/api/projects/${input.project}/query/`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${input.token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(12_000),
        redirect: 'error',
        body: JSON.stringify({
          query: {
            kind: 'FunnelsQuery',
            dateRange: { date_from: `-${input.days}d` },
            filterTestAccounts: true,
            series: events.map((event) => ({
              kind: 'EventsNode', event,
              properties: [{ key: 'courseId', value: input.courseId, operator: 'exact', type: 'event' }],
            })),
            funnelsFilter: {
              funnelVizType: 'steps', funnelOrderType: 'ordered',
              funnelWindowInterval: 14, funnelWindowIntervalUnit: 'day',
            },
          },
        }),
      });
      if (!response.ok) throw new Error('Query failed');
      return {
        status: 'ready', days: input.days, asOf: new Date().toISOString(),
        steps: parseFunnelCounts(await response.json(), events),
      };
    } catch {
      throw new ServiceUnavailableException('تعذّر جلب بيانات التحويل من PostHog. حاول مجددًا.');
    }
  }
}
