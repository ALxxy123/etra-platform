import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DiscordAccessService } from './discord-access.service';
import { DiscordApiClient } from './discord-api.client';
import { DiscordDiagnosticsService, type DiagnosticTarget } from './discord-diagnostics.service';
import {
  DISCORD_REPOSITORY,
  type BootcampDiscordConfigInput,
  type IDiscordRepository,
} from './discord.repository';

const ERROR_LABELS: Record<string, string> = {
  not_in_guild: 'الطالب ليس عضواً في السيرفر — يعيد الربط من صفحة المعسكر',
  rate_limited: 'حدّ Discord من الطلبات مؤقتاً',
  forbidden: 'البوت بلا صلاحية كافية أو دوره تحت دور المعسكر',
  unauthorized: 'توكن البوت مرفوض',
  not_found: 'السيرفر أو الدور غير موجود',
  unavailable: 'تعذّر الوصول إلى Discord',
  not_configured: 'متغيّرات Discord غير مضبوطة على الخادم',
  bad_request: 'طلب غير صالح',
  internal: 'خطأ داخلي',
};

const MAX_RETRY_USERS = 50;

/** إعداد Discord للمعسكرات وحالات فشل المزامنة — للأدمن. */
@Injectable()
export class DiscordAdminService {
  constructor(
    @Inject(DISCORD_REPOSITORY) private readonly repo: IDiscordRepository,
    private readonly access: DiscordAccessService,
    private readonly api: DiscordApiClient,
    private readonly diagnostics: DiscordDiagnosticsService,
  ) {}

  async getConfig(courseId: string) {
    await this.ensureBootcamp(courseId);
    const [config, counts] = await Promise.all([
      this.repo.findConfig(courseId),
      this.repo.countRoleGrants(courseId),
    ]);
    return {
      configured: Boolean(config),
      enabled: config?.enabled ?? false,
      // السيرفر الرسمي اقتراحٌ أوّلي للنموذج؛ المحفوظ في القاعدة هو ما يسري.
      guildId: config?.guildId ?? this.api.defaultGuildId ?? '',
      roleId: config?.roleId ?? '',
      liveChannelId: config?.liveChannelId ?? '',
      updatedAt: config?.updatedAt ?? null,
      serverReady: this.access.isAvailable,
      sync: counts,
    };
  }

  async saveConfig(courseId: string, input: BootcampDiscordConfigInput, actorId: string) {
    await this.ensureBootcamp(courseId);
    await this.repo.saveConfig(courseId, input, actorId);
    // تفعيلٌ لمعسكر فيه طلاب مربوطون: لا ينتظرون ضغطة لتصلهم أدوارهم.
    if (input.enabled) this.access.resyncCourseInBackground(courseId);
    return this.getConfig(courseId);
  }

  /** يفحص القيم المرسلة (قبل الحفظ) أو المحفوظة. */
  async diagnose(courseId: string, override?: Partial<DiagnosticTarget>) {
    await this.ensureBootcamp(courseId);
    const saved = await this.repo.findConfig(courseId);
    return this.diagnostics.run({
      guildId: override?.guildId ?? saved?.guildId ?? this.api.defaultGuildId ?? '',
      roleId: override?.roleId ?? saved?.roleId ?? '',
      liveChannelId: override?.liveChannelId ?? saved?.liveChannelId ?? '',
    });
  }

  async failures(courseId: string | null) {
    const rows = await this.repo.listRoleGrantFailures(courseId, 100);
    return rows.map((row) => ({
      id: row.id,
      student: { id: row.userId, fullName: row.user.fullName, email: row.user.email },
      course: { id: row.courseId, title: row.course.title },
      action: row.action,
      errorCode: row.lastErrorCode,
      errorLabel: ERROR_LABELS[row.lastErrorCode ?? 'internal'] ?? ERROR_LABELS.internal,
      attempts: row.attempts,
      lastErrorAt: row.lastErrorAt,
      nextAttemptAt: row.nextAttemptAt,
    }));
  }

  /** إعادة المحاولة الآن لكل فاشل (بسقف) — ويبقى الباقي لمهمة المصالحة. */
  async retryFailures(courseId: string | null) {
    const userIds = await this.repo.makeFailuresDue(courseId, new Date());
    const batch = userIds.slice(0, MAX_RETRY_USERS);
    for (const userId of batch) await this.access.reconcileUser(userId);
    const remaining = await this.repo.listRoleGrantFailures(courseId, 100);
    return { retried: batch.length, deferred: userIds.length - batch.length, stillFailing: remaining.length };
  }

  private async ensureBootcamp(courseId: string) {
    const bootcamp = await this.repo.findBootcamp(courseId);
    if (!bootcamp) throw new NotFoundException('المعسكر غير موجود');
    return bootcamp;
  }
}
