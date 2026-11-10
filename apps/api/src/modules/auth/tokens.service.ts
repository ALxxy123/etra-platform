import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@etra/constants';
import { AUTH } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';

export interface AccessTokenPayload {
  sub: string;
  sessionVersion?: number;
  email: string;
  role: Role;
  fullName: string;
}

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 أيام
/** مهلة إدخال رمز التطبيق بعد اجتياز الخطوة الأولى. */
export const TOTP_CHALLENGE_TTL_SECONDS = 5 * 60;

@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  /** يوقّع access token قصير العمر (15 دقيقة) */
  signAccessToken(payload: AccessTokenPayload): string {
    return this.jwt.sign(payload, {
      secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: AUTH.ACCESS_TOKEN_TTL,
    });
  }

  /**
   * إثبات «اجتاز الخطوة الأولى وينتظر رمز التطبيق» — قصير العمر.
   *
   * بسرّ **مختلف** عن رمز الوصول (لاحقة ثابتة): لو وُقّع بالسرّ نفسه لقبِله
   * `JwtStrategy` رمزَ وصول كاملاً، فتسقط الخطوة الثانية كلها.
   */
  signTotpChallenge(userId: string, sessionVersion: number): string {
    return this.jwt.sign(
      { sub: userId, sessionVersion },
      {
        secret: this.totpChallengeSecret(),
        expiresIn: TOTP_CHALLENGE_TTL_SECONDS,
      },
    );
  }

  verifyTotpChallenge(
    token: string,
  ): { userId: string; sessionVersion: number } | null {
    try {
      const claim = this.jwt.verify<{ sub: string; sessionVersion: number }>(
        token,
        { secret: this.totpChallengeSecret() },
      );
      return { userId: claim.sub, sessionVersion: claim.sessionVersion };
    } catch {
      return null;
    }
  }

  private totpChallengeSecret(): string {
    return `${this.config.getOrThrow<string>('JWT_ACCESS_SECRET')}:totp-challenge`;
  }

  /** ننشئ refresh token عشوائياً ونخزّن sha256 منه فقط (للبحث الحتمي) */
  async issueRefreshToken(
    userId: string,
    meta?: { userAgent?: string; ipAddress?: string },
    sessionVersion = 0,
  ): Promise<string> {
    const raw = randomBytes(48).toString('hex');
    const tokenHash = this.hash(raw);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        sessionVersion,
        tokenHash,
        userAgent: meta?.userAgent,
        ipAddress: meta?.ipAddress,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      },
    });
    return raw;
  }

  /**
   * يتحقق من refresh token ويُدوّره (rotation): يُبطل القديم ويصدر جديداً.
   * الإبطال ذرّي (`updateMany` بشرط `revokedAt: null`) — لو وصل الطلب نفسه
   * مرتين بالتزامن (شبكة متقطعة، تبويبان) يفوز واحد فقط، والثاني يُرفض
   * فلا تُصدَر جلستان من رمزٍ واحد (كشف إعادة استخدام الرمز).
   */
  async rotateRefreshToken(rawToken: string): Promise<{
    userId: string;
    newRawToken: string;
    sessionVersion: number;
  } | null> {
    const tokenHash = this.hash(rawToken);
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      return null;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: record.userId },
    });
    if (
      !user ||
      user.deletedAt ||
      user.status !== 'ACTIVE' ||
      user.sessionVersion !== record.sessionVersion
    )
      return null;
    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (revoked.count === 0) return null;
    const newRawToken = await this.issueRefreshToken(
      record.userId,
      {
        userAgent: record.userAgent ?? undefined,
        ipAddress: record.ipAddress ?? undefined,
      },
      record.sessionVersion,
    );
    const current = await this.prisma.user.findUnique({
      where: { id: record.userId },
    });
    if (!current || current.sessionVersion !== record.sessionVersion) {
      await this.revokeRefreshToken(newRawToken);
      throw new UnauthorizedException('جلسة منتهية، سجّل الدخول');
    }
    return {
      userId: record.userId,
      newRawToken,
      sessionVersion: record.sessionVersion,
    };
  }

  async revokeRefreshToken(rawToken: string): Promise<void> {
    const tokenHash = this.hash(rawToken);
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private hash(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }
}
