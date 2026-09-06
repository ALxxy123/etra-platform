import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ROLE_PERMISSIONS } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../../database/prisma/prisma.service';
import type { AccessTokenPayload } from '../tokens.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  }

  /** ما يُرجَع هنا يُحقن في request.user */
  async validate(payload: AccessTokenPayload): Promise<AuthUser> {
    const user = await this.prisma.user.findFirst({
      where: { id: payload.sub, deletedAt: null },
      select: {
        id: true,
        email: true,
        role: true,
        fullName: true,
        status: true,
        sessionVersion: true,
      },
    });
    if (
      !user ||
      user.status !== 'ACTIVE' ||
      (payload.sessionVersion ?? 0) !== user.sessionVersion
    ) {
      throw new UnauthorizedException('جلسة غير صالحة');
    }
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
      permissions: ROLE_PERMISSIONS[user.role],
    };
  }
}
