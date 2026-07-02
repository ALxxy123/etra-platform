import { createHash, randomBytes } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import type { User } from '@prisma/client';
import { ROLE_PERMISSIONS } from '@etra/constants';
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
        role: input.role,
        status: 'ACTIVE',
        wallet: { create: {} },
        ...(input.role === 'AMBASSADOR'
          ? {
              ambassadorProfile: {
                create: { code: await this.generateAmbassadorCode() },
              },
            }
          : {}),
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
    if (!user || user.deletedAt) {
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

  /** يولّد توكن إعادة تعيين كلمة المرور (يُرسل عبر البريد لاحقاً) */
  async requestPasswordReset(email: string): Promise<{ token: string } | null> {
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

  private async generateAmbassadorCode(): Promise<string> {
    for (let i = 0; i < 5; i++) {
      const code = `ETRA${randomBytes(3).toString('hex').toUpperCase()}`;
      const exists = await this.prisma.ambassadorProfile.findUnique({
        where: { code },
      });
      if (!exists) return code;
    }
    return `ETRA${Date.now().toString(36).toUpperCase()}`;
  }
}
