import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PERMISSIONS, ROLE_PERMISSIONS, type Role } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  SETTINGS_CATALOG,
  SETTING_KEYS,
  isSettingKey,
  validAmbassadorTierOrder,
  type SettingKey,
  type SettingValues,
  type UpdateSettingsInput,
} from './settings.catalog';

/**
 * متغيّرات بيئة تُستخدم كقيمة ابتدائية عند غياب المفتاح من القاعدة.
 * تُبقي النشر الحالي يعمل كما هو بعد نقل الإعدادات إلى اللوحة.
 */
const ENV_FALLBACK: Partial<Record<SettingKey, string>> = {
  'invoice.sellerName': 'INVOICE_SELLER_NAME',
};

/** عمر التخزين المؤقت — قصير كفاية ليلتقط تغييرات نسخة أخرى من التطبيق. */
const CACHE_TTL_MS = 30_000;

/**
 * الإعدادات المالية: مجموعة `finance` في الكتالوج (حدّ تابي، نسبة المرشد، خصم
 * الطالب، صلاحية روابط الدفع). تعديلها يمسّ إيراد إترا ومستحقات المرشدين،
 * فيُشترط له `FINANCE_SETTINGS_MANAGE` **في الخدمة نفسها** (لا في المتحكّم
 * وحده)، ويُسجَّل في `lifecycle_audits` داخل معاملة التعديل نفسها.
 */
export function isFinancialSetting(key: SettingKey): boolean {
  return SETTINGS_CATALOG[key].group === 'finance';
}

function adminFormatOf(key: SettingKey): 'sarMinor' | null {
  const entry = SETTINGS_CATALOG[key];
  return 'adminFormat' in entry && entry.adminFormat === 'sarMinor' ? 'sarMinor' : null;
}

export const FINANCIAL_SETTING_AUDIT_ACTION = 'settings.finance.update';

/** من يعدّل، ومعرّف الطلب للربط بالسجلّات. */
export type SettingsActorContext = {
  role?: Role;
  /** من ترويسة `X-Request-Id` إن وُجدت ونظيفة؛ وإلا يُولَّد. */
  requestId?: string;
};

/** معرّف طلب آمن للتسجيل: أحرف محدودة وطول محدود (لا حقن في السجلّات). */
export function safeRequestId(value: string | undefined): string {
  return value && /^[A-Za-z0-9._:-]{8,128}$/.test(value) ? value : randomUUID();
}

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private cache: SettingValues | null = null;
  private cachedAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** قيمة إعداد واحد بنوعه الصحيح. */
  async get<K extends SettingKey>(key: K): Promise<SettingValues[K]> {
    const all = await this.getAll();
    return all[key];
  }

  /**
   * قيمة إعداد واحد **من القاعدة الآن**، متجاوزةً التخزين المؤقت (٣٠ ثانية).
   *
   * لنقاط الفرض المالي وحدها: تعديلٌ أُجري على نسخة أخرى من التطبيق لا يجوز أن
   * يتأخّر أثره حتى ينتهي تخزين هذه النسخة. كلفته استعلام واحد بمفتاح فريد.
   */
  async getFresh<K extends SettingKey>(key: K): Promise<SettingValues[K]> {
    const row = await this.prisma.setting.findUnique({ where: { key }, select: { value: true } });
    return this.resolve(key, row?.value);
  }

  /** كل الإعدادات: الافتراضي ← متغيّر البيئة ← القاعدة. */
  async getAll(): Promise<SettingValues> {
    if (this.cache && Date.now() - this.cachedAt < CACHE_TTL_MS) {
      return this.cache;
    }

    const rows = await this.prisma.setting.findMany({
      where: { key: { in: SETTING_KEYS } },
    });
    const stored = new Map(rows.map((row) => [row.key, row.value]));

    // الكتابة عبر Record: TypeScript لا يضيّق النوع المُعيَّن عندما يكون
    // المفتاح اتحاداً، فالتعيين المباشر يُستنتج never.
    const values = {} as SettingValues;
    const sink = values as Record<string, unknown>;
    for (const key of SETTING_KEYS) {
      sink[key] = this.resolve(key, stored.get(key));
    }

    if (!validAmbassadorTierOrder(values)) {
      this.logger.warn(
        'شرائح سفراء قديمة غير متسقة — استُخدمت الشرائح الافتراضية حتى تصحيحها',
      );
      for (const key of SETTING_KEYS.filter((key) =>
        key.startsWith('ambassadors.tier'),
      )) {
        sink[key] = SETTINGS_CATALOG[key].default;
      }
    }

    this.cache = values;
    this.cachedAt = Date.now();
    return values;
  }

  /** الإعدادات المسموح بقراءتها بلا مصادقة (تُستخدم في واجهة المتجر). */
  async getPublic(): Promise<Partial<SettingValues>> {
    const all = await this.getAll();
    const out: Partial<SettingValues> = {};
    const sink = out as Record<string, unknown>;
    for (const key of SETTING_KEYS) {
      if (SETTINGS_CATALOG[key].publicRead) {
        sink[key] = all[key];
      }
    }
    return out;
  }

  /** وصف الكتالوج للوحة الأدمن (تسمية ومجموعة وقيمة حالية). */
  async describeForAdmin() {
    const all = await this.getAll();
    // The public calculation may use safe defaults for invalid legacy tiers.
    // Show their stored values to admins so they can actually repair them.
    const rows = await this.prisma.setting.findMany({
      where: { key: { startsWith: 'ambassadors.tier' } },
    });
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    return SETTING_KEYS.map((key) => ({
      key,
      label: SETTINGS_CATALOG[key].label,
      group: SETTINGS_CATALOG[key].group,
      isPublic: SETTINGS_CATALOG[key].publicRead,
      value: key.startsWith('ambassadors.tier')
        ? this.resolve(key, stored.get(key))
        : all[key],
      defaultValue: SETTINGS_CATALOG[key].default,
      /** `sarMinor`: هللات تُعرض وتُدخَل ريالاً في اللوحة. */
      format: adminFormatOf(key),
      /** يتطلّب صلاحية الإدارة المالية ويُدقَّق كل تعديل عليه. */
      financial: isFinancialSetting(key),
    }));
  }

  /**
   * تحديث جزئي. المفاتيح مُتحقَّق منها بمخطط zod في الـpipe العام،
   * فما يصل هنا صالح — نكتبه ونُبطل التخزين المؤقت فوراً.
   */
  async update(
    input: UpdateSettingsInput,
    actorId?: string,
    context: SettingsActorContext = {},
  ): Promise<SettingValues> {
    // Financial controls must pass the wallet policy version/audit endpoint.
    // The generic settings editor must never bypass its independent permissions.
    if (Object.keys(input).some((key) => key.startsWith('studentWallet.'))) {
      throw new BadRequestException('عدّل إعدادات المحفظة من قسم سياسات المحفظة الموثق');
    }
    // Ambassador perk policy changes money owed by buyers; its dedicated
    // endpoint writes the audit trail this generic editor does not.
    if (Object.keys(input).some((key) => key.startsWith('ambassadorPerks.'))) {
      throw new BadRequestException('عدّل سياسة خصم السفراء من «برنامج السفراء ← خصم السفراء» ليُسجَّل التغيير');
    }
    const entries = Object.entries(input).filter(
      ([key, value]) => isSettingKey(key) && value !== undefined,
    ) as [SettingKey, SettingValues[SettingKey]][];

    // المالية: صلاحية صريحة وفاعل معروف — لا تعديل مالي مجهول المصدر من أي مُنادٍ.
    const financial = entries.filter(([key]) => isFinancialSetting(key));
    const requestId = safeRequestId(context.requestId);
    if (financial.length > 0) {
      const granted = context.role ? (ROLE_PERMISSIONS[context.role] ?? []) : [];
      if (!actorId || !granted.includes(PERMISSIONS.FINANCE_SETTINGS_MANAGE)) {
        throw new ForbiddenException('تعديل الإعدادات المالية يتطلّب صلاحية الإدارة المالية');
      }
    }

    try {
    await this.prisma.$transaction(async (tx) => {
      // Validate against fresh stored values under one lock, not a stale cache.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(1293, 1)`;
      const previousFinancial = new Map(
        financial.length
          ? (await tx.setting.findMany({ where: { key: { in: financial.map(([key]) => key) } } }))
              .map((row) => [row.key, row.value] as const)
          : [],
      );
      if (entries.some(([key]) => key.startsWith('ambassadors.tier'))) {
        const rows = await tx.setting.findMany({
          where: { key: { in: SETTING_KEYS } },
        });
        const stored = new Map(rows.map((row) => [row.key, row.value]));
        const merged = {} as SettingValues;
        const sink = merged as Record<string, unknown>;
        for (const key of SETTING_KEYS)
          sink[key] = this.resolve(key, stored.get(key));
        for (const [key, value] of entries) sink[key] = value;
        if (!validAmbassadorTierOrder(merged)) {
          throw new BadRequestException(
            'يجب أن تزيد حدود العمليات ومبالغ العمولة بين الشرائح المفعلة دون تكرار',
          );
        }
      }
      for (const [key, value] of entries) {
        const before = actorId && key.startsWith('guidance.')
          ? await tx.setting.findUnique({ where: { key }, select: { value: true } }) : null;
        const saved = await tx.setting.upsert({
          where: { key },
          create: {
            key,
            value: value as never,
            group: SETTINGS_CATALOG[key].group,
          },
          update: { value: value as never },
        });
        if (actorId && key.startsWith('guidance.')) {
          await tx.guidanceAudit.create({ data: { actorId, action: 'settings.guidance.update', entityType: 'setting', entityId: saved.id,
            metadata: { key, previous: before?.value ?? SETTINGS_CATALOG[key].default, next: value } as never } });
        }
      }
      // في المعاملة نفسها: التعديل المالي وسجلّه يُكتبان معاً أو لا يُكتب أيّهما.
      // «السابق» من القاعدة تحت القفل نفسه لا من الكاش.
      for (const [key, value] of financial) {
        await tx.lifecycleAudit.create({ data: {
          actorId: actorId!,
          action: FINANCIAL_SETTING_AUDIT_ACTION,
          target: `setting:${key}`,
          reason: 'تعديل إعداد مالي من لوحة الإعدادات',
          data: {
            key,
            previous: this.resolve(key, previousFinancial.get(key)) as never,
            next: value as never,
            outcome: 'APPLIED',
            requestId,
            role: context.role ?? null,
          },
        } });
      }
    });
    } catch (error) {
      // المحاولة الفاشلة تُسجَّل كذلك — خارج المعاملة التي أُلغيت — بلا تفاصيل داخلية.
      if (financial.length > 0 && actorId) {
        await this.prisma.lifecycleAudit.createMany({ data: financial.map(([key, value]) => ({
          actorId,
          action: FINANCIAL_SETTING_AUDIT_ACTION,
          target: `setting:${key}`,
          reason: 'محاولة تعديل إعداد مالي لم تكتمل',
          data: { key, next: value as never, outcome: 'FAILED', requestId, role: context.role ?? null,
            error: error instanceof Error ? error.name : 'UnknownError' },
        })) }).catch((auditError: unknown) =>
          this.logger.error(`تعذّر تسجيل محاولة تعديل مالية فاشلة (${requestId}): ${String(auditError)}`));
      }
      throw error;
    }

    this.invalidate();
    this.logger.log(`حُدّثت الإعدادات (${requestId}): ${entries.map(([k]) => k).join('، ')}`);
    return this.getAll();
  }

  invalidate(): void {
    this.cache = null;
    this.cachedAt = 0;
  }

  /**
   * يبني قيمة مفتاح واحد. القيمة المخزّنة قد تكون قديمة أو تالفة بعد تغيير
   * المخطط، فنتحقق منها ونسقط للافتراضي بدل أن نُسقط الطلب كله.
   */
  private resolve<K extends SettingKey>(
    key: K,
    storedValue: unknown,
  ): SettingValues[K] {
    const entry = SETTINGS_CATALOG[key];

    if (storedValue !== undefined && storedValue !== null) {
      const parsed = entry.schema.safeParse(storedValue);
      if (parsed.success) return parsed.data as SettingValues[K];
      this.logger.warn(
        `قيمة الإعداد "${key}" في القاعدة غير صالحة — استُخدم الافتراضي`,
      );
    }

    const envName = ENV_FALLBACK[key];
    if (envName) {
      // متغيّر بيئة فارغ = معطّل لا قيمة (لوحة CranL تُفرّغ ولا تحذف)
      const raw = this.config.get<string>(envName)?.trim();
      if (raw) {
        const coerced = typeof entry.default === 'number' ? Number(raw) : raw;
        const parsed = entry.schema.safeParse(coerced);
        if (parsed.success) return parsed.data as SettingValues[K];
        this.logger.warn(
          `متغيّر البيئة ${envName} لا يطابق مخطط الإعداد "${key}" — أُهمل`,
        );
      }
    }

    return entry.default as SettingValues[K];
  }
}
