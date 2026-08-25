import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '@etra/constants';
import { AUTH } from '@etra/constants';
import { PrismaService } from '../../database/prisma/prisma.service';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  role: Role;
  fullName: string;
}

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 أيام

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

  /** ننشئ refresh token عشوائياً ونخزّن sha256 منه فقط (للبحث الحتمي) */
  async issueRefreshToken(
    userId: string,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<string> {
    const raw = randomBytes(48).toString('hex');
    const tokenHash = this.hash(raw);
    await this.prisma.refreshToken.create({
      data: {
        userId,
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
  } | null> {
    const tokenHash = this.hash(rawToken);
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
    if (!record || record.revokedAt || record.expiresAt < new Date()) {
      return null;
    }
    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    if (revoked.count === 0) return null;
    const newRawToken = await this.issueRefreshToken(record.userId, {
      userAgent: record.userAgent ?? undefined,
      ipAddress: record.ipAddress ?? undefined,
    });
    return { userId: record.userId, newRawToken };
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
