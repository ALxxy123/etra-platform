import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type UserTotp } from '@prisma/client';
import * as QRCode from 'qrcode';
import { BRAND } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  base32Encode,
  decryptTotpSecret,
  deriveTotpKey,
  encryptTotpSecret,
  generateTotpSecret,
  matchTotp,
  totpKeyUri,
} from './totp';

/** محاولات خاطئة متتالية قبل القفل — ٦ أرقام تُخمَّن بالتكرار لولا هذا. */
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
const RECOVERY_CODE_COUNT = 10;

export interface TotpStatus {
  enabled: boolean;
  enabledAt: Date | null;
  recoveryCodesLeft: number;
}

export interface TotpSetup {
  /** السرّ نصاً لمن يتعذّر عليه مسح الرمز — يُعرض مرة واحدة أثناء الإعداد. */
  secret: string;
  keyUri: string;
  qrDataUrl: string;
}

const INVALID_CODE = 'الرمز غير صحيح';

/**
 * جدول `user_totp` غير موجود بعد (P2021): الكود نُشر قبل تشغيل هجرته.
 *
 * هجرة الإنتاج خطوة يدوية منفصلة عن النشر، وهذا السؤال يُطرح عند **كل**
 * تسجيل دخول؛ فرميُ الخطأ هنا يُسقط دخول المنصة كلها بسبب ميزة لم يفعّلها
 * أحد. والجواب «لا» صحيحٌ لا متساهل: بلا جدول لا يوجد حساب مفعّل أصلاً.
 * أي خطأ آخر (انقطاع القاعدة مثلاً) يُرمى كما هو — لا يُفتح الباب بالشك.
 */
export function isMissingTotpTable(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2021'
  );
}

/**
 * التحقق بخطوتين بتطبيق مصادقة.
 *
 * مستقلّ عن البريد عمداً: رمز البريد يقفل الحساب متى تعطّل المزوّد (ولهذا
 * أُعفيت منه الإدارة)، أما هذا فيُولَّد على جوال صاحبه بلا شبكة. والمخرج عند
 * ضياع الجوال رموز الاسترداد، ثم أدمن آخر يعيد الضبط.
 */
@Injectable()
export class TotpService {
  private readonly logger = new Logger(TotpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** هل يلزم هذا الحسابَ رمزُ التطبيق عند الدخول؟ */
  async isEnabled(userId: string): Promise<boolean> {
    try {
      const row = await this.prisma.userTotp.findUnique({
        where: { userId },
        select: { enabledAt: true },
      });
      return Boolean(row?.enabledAt);
    } catch (error) {
      if (!isMissingTotpTable(error)) throw error;
      this.logger.error(
        'جدول user_totp غير موجود — شغّل هجرة 20261110000100_user_totp. التحقق بخطوتين معطّل حتى ذلك.',
      );
      return false;
    }
  }

  async status(userId: string): Promise<TotpStatus> {
    const row = await this.prisma.userTotp.findUnique({ where: { userId } });
    const enabled = Boolean(row?.enabledAt);
    return {
      enabled,
      enabledAt: row?.enabledAt ?? null,
      recoveryCodesLeft: enabled ? (row?.recoveryCodes.length ?? 0) : 0,
    };
  }

  /**
   * يبدأ الإعداد: سرّ جديد **غير مفعّل**. لا يُطلب عند الدخول حتى يثبت صاحبه
   * برمز أن تطبيقه يولّد الصحيح — وإلا قفل نفسه بمسحٍ لم يكتمل.
   * إعادة النداء تستبدل السرّ المعلّق (مسح رمز قديم لم يُؤكَّد لا قيمة له).
   */
  async beginSetup(user: { id: string; email: string }): Promise<TotpSetup> {
    if (await this.isEnabled(user.id)) {
      throw new ConflictException('التحقق بخطوتين مفعّل مسبقاً');
    }
    const secret = generateTotpSecret();
    const secretEnc = encryptTotpSecret(secret, this.key());
    await this.prisma.userTotp.upsert({
      where: { userId: user.id },
      create: { userId: user.id, secretEnc },
      update: {
        secretEnc,
        enabledAt: null,
        lastUsedStep: null,
        failedAttempts: 0,
        lockedUntil: null,
        recoveryCodes: [],
      },
    });
    const keyUri = totpKeyUri({
      secret,
      account: user.email,
      issuer: BRAND.nameLatin,
    });
    return {
      secret,
      keyUri,
      qrDataUrl: await QRCode.toDataURL(keyUri, { margin: 1, width: 232 }),
    };
  }

  /** يؤكّد الإعداد برمز من التطبيق ويعيد رموز الاسترداد — تُعرض مرة واحدة. */
  async enable(userId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const row = await this.prisma.userTotp.findUnique({ where: { userId } });
    if (!row) throw new BadRequestException('ابدأ الإعداد أولاً');
    if (row.enabledAt) {
      throw new ConflictException('التحقق بخطوتين مفعّل مسبقاً');
    }
    const step = await this.consumeTotp(row, code);

    const recoveryCodes = generateRecoveryCodes();
    // شرط `enabledAt: null` يجعل التفعيل يفوز مرة واحدة لو تسابق طلبان.
    const claimed = await this.prisma.userTotp.updateMany({
      where: { userId, enabledAt: null },
      data: {
        enabledAt: new Date(),
        lastUsedStep: step,
        failedAttempts: 0,
        lockedUntil: null,
        recoveryCodes: recoveryCodes.map(hashRecoveryCode),
      },
    });
    if (claimed.count !== 1) {
      throw new ConflictException('التحقق بخطوتين مفعّل مسبقاً');
    }
    this.logger.log(`TOTP enabled: ${userId}`);
    return { recoveryCodes };
  }

  /** الإيقاف يطلب رمزاً (من التطبيق أو استرداد): جلسة مسروقة وحدها لا تكفي. */
  async disable(userId: string, code: string): Promise<void> {
    const row = await this.requireEnabled(userId);
    await this.consumeAny(row, code);
    await this.prisma.userTotp.delete({ where: { userId } });
    this.logger.log(`TOTP disabled by owner: ${userId}`);
  }

  async regenerateRecoveryCodes(
    userId: string,
    code: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const row = await this.requireEnabled(userId);
    await this.consumeTotp(row, code);
    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.userTotp.update({
      where: { userId },
      data: { recoveryCodes: recoveryCodes.map(hashRecoveryCode) },
    });
    return { recoveryCodes };
  }

  /**
   * أدمن يعيد ضبط حسابٍ **غير حسابه** فقد صاحبه جواله ورموز استرداده.
   * منع النفس مقصود: جلسة أدمن مسروقة كانت ستزيل بها بوّابتها هي.
   * وتُبطَل جلسات الحساب: مَن طلب الإعادة قد يكون منتحلاً أقنع الأدمن.
   */
  async adminReset(targetUserId: string, actorId: string): Promise<void> {
    if (targetUserId === actorId) {
      throw new ForbiddenException(
        'لا تعيد ضبط حسابك أنت — أوقفه برمز من تطبيقك أو برمز استرداد',
      );
    }
    const row = await this.prisma.userTotp.findUnique({
      where: { userId: targetUserId },
    });
    if (!row) throw new NotFoundException('التحقق بخطوتين غير مفعّل لهذا الحساب');

    await this.prisma.$transaction([
      this.prisma.userTotp.delete({ where: { userId: targetUserId } }),
      this.prisma.user.update({
        where: { id: targetUserId },
        data: { sessionVersion: { increment: 1 } },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId: targetUserId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    this.logger.warn(`TOTP reset for ${targetUserId} by admin ${actorId}`);
  }

  /** الخطوة الثانية عند الدخول: رمز التطبيق أو رمز استرداد. يرمي عند الفشل. */
  async verifyLogin(userId: string, code: string): Promise<void> {
    const row = await this.requireEnabled(userId);
    await this.consumeAny(row, code);
  }

  // ---- داخلي ----

  private key(): Buffer {
    return deriveTotpKey(
      this.config.get<string>('TOTP_ENCRYPTION_KEY') ??
        this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
    );
  }

  private async requireEnabled(userId: string): Promise<UserTotp> {
    const row = await this.prisma.userTotp.findUnique({ where: { userId } });
    if (!row?.enabledAt) {
      throw new BadRequestException('التحقق بخطوتين غير مفعّل');
    }
    return row;
  }

  private assertNotLocked(row: UserTotp): void {
    if (row.lockedUntil && row.lockedUntil > new Date()) {
      const minutes = Math.ceil(
        (row.lockedUntil.getTime() - Date.now()) / 60_000,
      );
      throw new HttpException(
        `محاولات كثيرة خاطئة — حاول بعد ${minutes} دقيقة`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async consumeAny(row: UserTotp, rawCode: string): Promise<void> {
    const code = rawCode.replace(/\s+/g, '');
    if (/^\d{6}$/.test(code)) {
      await this.consumeTotp(row, code);
      return;
    }
    await this.consumeRecoveryCode(row, code);
  }

  /** @returns النافذة الزمنية التي قُبل رمزها. */
  private async consumeTotp(row: UserTotp, rawCode: string): Promise<number> {
    this.assertNotLocked(row);
    const code = rawCode.replace(/\s+/g, '');
    const secret = decryptTotpSecret(row.secretEnc, this.key());
    if (!secret) {
      // المفتاح تغيّر (تدوير سرّ الخادم بلا TOTP_ENCRYPTION_KEY). لا نعدّها
      // محاولة خاطئة: الخطأ ليس من صاحب الحساب، ورموز الاسترداد ما زالت تعمل.
      this.logger.error(`TOTP secret undecryptable for ${row.userId}`);
      throw new BadRequestException(
        'تعذّر التحقق من رمز التطبيق — استخدم رمز استرداد أو تواصل مع الإدارة',
      );
    }

    const step = matchTotp(secret, code, Date.now(), row.lastUsedStep);
    if (step === null) return this.fail(row);

    if (!row.enabledAt) return step; // التفعيل يكتب النافذة مع `enabledAt`.

    // الشرط يجعل القبول ذرّياً: طلبان بالرمز نفسه يفوز أحدهما فقط.
    const claimed = await this.prisma.userTotp.updateMany({
      where: {
        userId: row.userId,
        OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: step } }],
      },
      data: { lastUsedStep: step, failedAttempts: 0, lockedUntil: null },
    });
    if (claimed.count !== 1) return this.fail(row);
    return step;
  }

  private async consumeRecoveryCode(row: UserTotp, code: string): Promise<void> {
    this.assertNotLocked(row);
    const hash = hashRecoveryCode(code);
    if (!row.recoveryCodes.includes(hash)) {
      await this.fail(row);
      return;
    }
    // `has` في الشرط: الرمز يُستهلك مرة واحدة ولو وصل طلبان معاً.
    const claimed = await this.prisma.userTotp.updateMany({
      where: { userId: row.userId, recoveryCodes: { has: hash } },
      data: {
        recoveryCodes: row.recoveryCodes.filter((item) => item !== hash),
        failedAttempts: 0,
        lockedUntil: null,
      },
    });
    if (claimed.count !== 1) await this.fail(row);
    this.logger.warn(`TOTP recovery code used: ${row.userId}`);
  }

  private async fail(row: UserTotp): Promise<never> {
    const updated = await this.prisma.userTotp.update({
      where: { userId: row.userId },
      data: { failedAttempts: { increment: 1 } },
      select: { failedAttempts: true },
    });
    if (updated.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      await this.prisma.userTotp.update({
        where: { userId: row.userId },
        data: {
          failedAttempts: 0,
          lockedUntil: new Date(Date.now() + LOCK_MS),
        },
      });
      this.logger.warn(`TOTP locked after repeated failures: ${row.userId}`);
    }
    throw new BadRequestException(INVALID_CODE);
  }
}

/** `XXXXX-XXXXX` — ٥٠ بتاً من العشوائية، تُكتب باليد دون التباس أحرف. */
function generateRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** sha256 يكفي: الرمز عشوائي عالي الإنتروبيا لا كلمة مرور تُخمَّن بقاموس. */
export function hashRecoveryCode(code: string): string {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return createHash('sha256').update(normalized).digest('hex');
}
