import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import type { User } from '@prisma/client';
import { ROLE_PERMISSIONS, ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import type {
  BootstrapAdminInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from '@etra/validators';
import { PrismaService } from '../../database/prisma/prisma.service';
import { TokensService } from './tokens.service';

export interface AuthResult {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

const RESET_TTL_MS = 60 * 60 * 1000; // ساعة واحدة

interface PasswordResetDeliveryConfig {
  webhookUrl: string;
  resetBaseUrl: string;
  token?: string;
  from?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly config: ConfigService,
  ) {}

  async register(
    input: RegisterInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const email = input.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('البريد الإلكتروني مستخدم مسبقاً');
    }

    const passwordHash = await argon2.hash(input.password);

    // ننشئ المستخدم + المحفظة في معاملة واحدة، وبروفايل السفير إن لزم
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone,
        role: ROLES.STUDENT,
        status: 'ACTIVE',
        wallet: { create: {} },
      },
    });

    this.logger.log(`New user registered: ${user.id} (${user.role})`);
    return this.issueSession(user, meta);
  }

  async bootstrapAdmin(
    input: BootstrapAdminInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const existingAdmin = await this.prisma.user.count({
      where: { role: 'ADMIN', deletedAt: null },
    });
    if (existingAdmin > 0) {
      throw new ConflictException('تم إنشاء حساب مدير مسبقاً');
    }

    const expectedToken = this.config.get<string>('ADMIN_BOOTSTRAP_TOKEN');
    if (expectedToken && input.token !== expectedToken) {
      throw new UnauthorizedException('رمز تهيئة المدير غير صحيح');
    }
    if (!expectedToken && this.config.get<string>('NODE_ENV') === 'production') {
      throw new UnauthorizedException('ADMIN_BOOTSTRAP_TOKEN مطلوب في الإنتاج');
    }

    const email = input.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('البريد الإلكتروني مستخدم مسبقاً');

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(input.password),
        fullName: input.fullName,
        phone: input.phone,
        role: 'ADMIN',
        status: 'ACTIVE',
        wallet: { create: {} },
      },
    });

    this.logger.log(`Bootstrap admin created: ${user.id}`);
    return this.issueSession(user, meta);
  }

  async login(
    input: LoginInput,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const user = await this.prisma.user.findFirst({
      where: { email: input.email.toLowerCase(), deletedAt: null },
    });
    if (!user) throw new UnauthorizedException('بيانات الدخول غير صحيحة');

    const valid = await argon2.verify(user.passwordHash, input.password);
    if (!valid) throw new UnauthorizedException('بيانات الدخول غير صحيحة');

    if (user.status === 'SUSPENDED') {
      throw new UnauthorizedException('الحساب موقوف، تواصل مع الدعم');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return this.issueSession(user, meta);
  }

  async refresh(rawToken: string): Promise<AuthResult> {
    const rotated = await this.tokens.rotateRefreshToken(rawToken);
    if (!rotated) throw new UnauthorizedException('جلسة منتهية، سجّل الدخول');

    const user = await this.prisma.user.findUnique({
      where: { id: rotated.userId },
    });
    if (!user || user.deletedAt || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('جلسة غير صالحة');
    }

    return {
      user: this.toAuthUser(user),
      accessToken: this.tokens.signAccessToken(this.toPayload(user)),
      refreshToken: rotated.newRawToken,
    };
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (rawToken) await this.tokens.revokeRefreshToken(rawToken);
  }

  /** يولّد رابط إعادة تعيين كلمة المرور ويرسله عبر مزود التسليم المكوّن. */
  async requestPasswordReset(email: string): Promise<{ token: string } | null> {
    const delivery = this.passwordResetDeliveryConfig();
    if (!delivery) {
      throw new ServiceUnavailableException(
        'خدمة إعادة تعيين كلمة المرور غير مفعّلة حالياً',
      );
    }

    const user = await this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), deletedAt: null },
    });
    // لا نكشف وجود البريد من عدمه (أمان)
    if (!user) return null;

    const raw = randomBytes(32).toString('hex');
    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        token: createHash('sha256').update(raw).digest('hex'),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    });
    await this.deliverPasswordResetEmail(delivery, user.email, raw);
    return { token: raw };
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const tokenHash = createHash('sha256').update(input.token).digest('hex');
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { token: tokenHash },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw new UnauthorizedException('رابط إعادة التعيين غير صالح أو منتهٍ');
    }

    const passwordHash = await argon2.hash(input.password);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
      // إبطال كل جلسات المستخدم بعد تغيير كلمة المرور
      this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  private async issueSession(
    user: User,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<AuthResult> {
    const accessToken = this.tokens.signAccessToken(this.toPayload(user));
    const refreshToken = await this.tokens.issueRefreshToken(user.id, meta);
    return { user: this.toAuthUser(user), accessToken, refreshToken };
  }

  private toPayload(user: User) {
    return {
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
    };
  }

  private toAuthUser(user: User): AuthUser {
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      permissions: ROLE_PERMISSIONS[user.role],
    };
  }

  private passwordResetDeliveryConfig(): PasswordResetDeliveryConfig | null {
    const webhookUrl = this.config.get<string>('PASSWORD_RESET_DELIVERY_URL');
    if (!webhookUrl) return null;

    const webOrigin = this.config.get<string>('WEB_ORIGIN') ?? 'http://localhost:3000';
    return {
      webhookUrl,
      resetBaseUrl:
        this.config.get<string>('PASSWORD_RESET_URL') ?? `${webOrigin}/reset-password`,
      token: this.config.get<string>('PASSWORD_RESET_DELIVERY_TOKEN'),
      from: this.config.get<string>('PASSWORD_RESET_FROM'),
    };
  }

  private async deliverPasswordResetEmail(
    delivery: PasswordResetDeliveryConfig,
    email: string,
    token: string,
  ): Promise<void> {
    const resetUrl = new URL(delivery.resetBaseUrl);
    resetUrl.searchParams.set('token', token);

    const subject = 'إعادة تعيين كلمة المرور - إترا';
    const text = [
      'وصلنا طلب إعادة تعيين كلمة المرور لحسابك في إترا.',
      `استخدم الرابط التالي خلال ساعة واحدة: ${resetUrl.toString()}`,
      'إذا لم تطلب ذلك، تجاهل هذه الرسالة.',
    ].join('\n\n');
    const html = [
      '<p>وصلنا طلب إعادة تعيين كلمة المرور لحسابك في إترا.</p>',
      `<p><a href="${escapeHtml(resetUrl.toString())}">إعادة تعيين كلمة المرور</a></p>`,
      '<p>ينتهي الرابط خلال ساعة واحدة. إذا لم تطلب ذلك، تجاهل هذه الرسالة.</p>',
    ].join('');

    try {
      const response = await fetch(delivery.webhookUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(delivery.token ? { authorization: `Bearer ${delivery.token}` } : {}),
        },
        body: JSON.stringify({
          from: delivery.from,
          to: email,
          subject,
          text,
          html,
        }),
      });
      if (!response.ok) {
        throw new Error(`Password reset delivery failed: ${response.status}`);
      }
    } catch (error) {
      this.logger.error('Password reset delivery failed', error);
      throw new ServiceUnavailableException(
        'تعذر إرسال رابط إعادة تعيين كلمة المرور حالياً',
      );
    }
  }
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
