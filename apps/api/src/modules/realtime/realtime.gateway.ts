import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { parseWebOrigins } from '../../config/security-headers';
import { PrismaService } from '../../database/prisma/prisma.service';
import type { AccessTokenPayload } from '../auth/tokens.service';

function userRoom(userId: string): string {
  return `user:${userId}`;
}

/**
 * بوابة WebSocket مركزية. تصادق على الاتصال بالـ JWT في الـ handshake،
 * وتضع كل مستخدم في غرفة خاصة به ليتلقى أحداثه فقط.
 */
@WebSocketGateway({
  cors: {
    origin: parseWebOrigins(
      process.env.WEB_ORIGIN,
      process.env.EXTRA_CORS_ORIGINS,
    ),
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token =
        (client.handshake.auth?.token as string | undefined) ??
        client.handshake.headers.authorization?.replace('Bearer ', '');
      if (!token) {
        client.disconnect(true);
        return;
      }
      const payload = this.jwt.verify<AccessTokenPayload>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      // الـJWT قد يبقى صالحاً بعد إيقاف الحساب أو حذفه؛ نتحقق من الحالة
      // الحالية قبل فتح قناة لحظية خاصة به.
      const activeUser = await this.prisma.user.findFirst({
        where: { id: payload.sub, status: 'ACTIVE', deletedAt: null },
        select: { id: true },
      });
      if (!activeUser) {
        client.disconnect(true);
        return;
      }
      await client.join(userRoom(payload.sub));
      this.logger.debug(`Socket connected: user ${payload.sub}`);
    } catch {
      client.disconnect(true);
    }
  }

  /** يبثّ حدثاً لمستخدم محدد */
  emitToUser(userId: string, event: string, payload: unknown): void {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }
}
