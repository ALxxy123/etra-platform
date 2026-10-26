import { Logger, type DynamicModule } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

/**
 * Scheduled jobs are a per-instance decision, separate from serving HTTP.
 * `SCHEDULER_ENABLED=false` boots the API with every @Cron inert — for a second
 * instance on the same database (it must not run competing workers) or for a
 * maintenance boot. Unset keeps today's behaviour: jobs run.
 */
export function schedulerEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.SCHEDULER_ENABLED?.trim().toLowerCase();
  if (!value || value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`SCHEDULER_ENABLED must be true or false, got "${value}"`);
}

export function schedulerImports(env: Record<string, string | undefined> = process.env): DynamicModule[] {
  if (schedulerEnabled(env)) return [ScheduleModule.forRoot()];
  new Logger('Scheduler').warn('SCHEDULER_ENABLED=false: scheduled jobs are disabled on this instance');
  return [];
}
