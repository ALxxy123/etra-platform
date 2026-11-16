import { Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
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
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly expiryTimers = new Map<Socket, ReturnType<typeof setTimeout>>();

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
      const payload = this.jwt.verify<AccessTokenPayload & { exp?: number }>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) ||
          !Number.isFinite(payload.exp * 1000) || payload.exp * 1000 <= Date.now()) {
        client.disconnect(true);
        return;
      }
      // الـJWT قد يبقى صالحاً بعد إيقاف الحساب أو حذفه؛ نتحقق من الحالة
      // الحالية قبل فتح قناة لحظية خاصة به.
      const activeUser = await this.prisma.user.findFirst({
        where: { id: payload.sub, status: 'ACTIVE', deletedAt: null },
        select: { id: true, sessionVersion: true },
      });
      if (
        !activeUser ||
        activeUser.sessionVersion !== (payload.sessionVersion ?? 0)
      ) {
        client.disconnect(true);
        return;
      }
      client.data.userId = payload.sub;
      client.data.sessionVersion = payload.sessionVersion ?? 0;
      client.data.expiresAt = payload.exp * 1000;
      await client.join(userRoom(payload.sub));
      if (!client.connected) return;
      this.scheduleExpiry(client);
      this.logger.debug(`Socket connected: user ${payload.sub}`);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const timer = this.expiryTimers.get(client);
    if (timer) clearTimeout(timer);
    this.expiryTimers.delete(client);
  }

  onModuleDestroy(): void {
    for (const timer of this.expiryTimers.values()) clearTimeout(timer);
    this.expiryTimers.clear();
  }

  private scheduleExpiry(client: Socket): void {
    this.handleDisconnect(client);
    const remaining = client.data.expiresAt - Date.now();
    if (remaining <= 0) {
      client.disconnect(true);
      return;
    }
    // Node clamps overflowing timeouts to 1 ms; rearm long-lived tokens safely.
    const timer = setTimeout(() => this.scheduleExpiry(client), Math.min(remaining, 2_147_483_647));
    timer.unref();
    this.expiryTimers.set(client, timer);
  }

  /** يبثّ حدثاً لمستخدم محدد */
  async emitToUser(
    userId: string,
    event: string,
    payload: unknown,
  ): Promise<void> {
    if (!this.server) return;
    try {
      const user = await this.prisma.user.findFirst({
        where: { id: userId, status: 'ACTIVE', deletedAt: null },
        select: { sessionVersion: true },
      });
      const sockets = await this.server.in(userRoom(userId)).fetchSockets();
      for (const socket of sockets) {
        if (!user || socket.data.sessionVersion !== user.sessionVersion ||
            !Number.isFinite(socket.data.expiresAt) || socket.data.expiresAt <= Date.now())
          socket.disconnect(true);
        else socket.emit(event, payload);
      }
    } catch (error) {
      this.logger.error('تعذّر إرسال حدث لحظي', error);
    }
  }

  /**
   * يبثّ حدثاً لجماعة بحمولة **مخصّصة لكل مستلم** (محادثة مجموعة: «رسالتي»
   * وحجب هوية المرسل يختلفان من مشاهد لآخر).
   *
   * استعلام واحد عن حالة الحسابات مهما بلغ العدد، والحمولة تُبنى لصاحب
   * المقبس نفسه لا لغرفة — فلا تصل نسخة مستخدم إلى آخر. المقبس الذي لا يحمل
   * معرّف صاحبه يُتخطّى بدل أن يُخمَّن له.
   */
  async emitToUsers(
    userIds: string[],
    event: string,
    payloadFor: (userId: string) => unknown,
  ): Promise<void> {
    if (!this.server) return;
    const unique = [...new Set(userIds)];
    if (!unique.length) return;
    try {
      const users = await this.prisma.user.findMany({
        where: { id: { in: unique }, status: 'ACTIVE', deletedAt: null },
        select: { id: true, sessionVersion: true },
      });
      const versions = new Map(users.map((user) => [user.id, user.sessionVersion]));
      const sockets = await this.server.in(unique.map(userRoom)).fetchSockets();
      for (const socket of sockets) {
        const userId = socket.data.userId as string | undefined;
        if (!userId || !unique.includes(userId)) continue;
        const version = versions.get(userId);
        if (version === undefined || socket.data.sessionVersion !== version ||
            !Number.isFinite(socket.data.expiresAt) || socket.data.expiresAt <= Date.now())
          socket.disconnect(true);
        else socket.emit(event, payloadFor(userId));
      }
    } catch (error) {
      this.logger.error('تعذّر إرسال حدث لحظي لجماعة', error);
    }
  }
}
