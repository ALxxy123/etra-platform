import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '@prisma/client';
import { EgressClient, EgressStatus, EncodedFileOutput, EncodedFileType, RoomCompositeEgressRequest, RoomEgress, S3Upload } from 'livekit-server-sdk';
import { PrismaService } from '../../database/prisma/prisma.service';
import { LivekitService } from './livekit.service';

type State = 'PENDING' | 'READY' | 'FAILED';
export function recordingState(info: EgressStatus[], objectConfirmed: boolean, deadlinePassed: boolean): State {
  if (info.includes(EgressStatus.EGRESS_COMPLETE) && objectConfirmed) return 'READY';
  if (deadlinePassed || (info.length > 0 && info.every((status) => status >= EgressStatus.EGRESS_FAILED))) return 'FAILED';
  return 'PENDING';
}

@Injectable()
export class LiveRecordingService {
  private readonly logger = new Logger(LiveRecordingService.name);
  private storageClient?: S3Client;
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly livekit: LivekitService) {}

  private storage() {
    const endpoint = this.config.get<string>('LIVE_RECORDING_S3_ENDPOINT')?.trim();
    const bucket = this.config.get<string>('LIVE_RECORDING_S3_BUCKET')?.trim();
    const accessKeyId = this.config.get<string>('LIVE_RECORDING_S3_ACCESS_KEY')?.trim();
    const secretAccessKey = this.config.get<string>('LIVE_RECORDING_S3_SECRET')?.trim();
    const region = this.config.get<string>('LIVE_RECORDING_S3_REGION')?.trim() || 'auto';
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
    try {
      const url = new URL(endpoint);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    } catch { return null; }
    return { endpoint, bucket, accessKeyId, secretAccessKey, region };
  }

  available() {
    return this.config.get('LIVE_RECORDING_ENABLED') === 'true' && this.config.get('SCHEDULER_ENABLED') !== 'false' && Boolean(this.storage());
  }

  private client(storage: NonNullable<ReturnType<LiveRecordingService['storage']>>) {
    return this.storageClient ??= new S3Client({
      endpoint: storage.endpoint, region: storage.region, forcePathStyle: true,
      credentials: { accessKeyId: storage.accessKeyId, secretAccessKey: storage.secretAccessKey },
      maxAttempts: 1,
    });
  }

  async createRoom(tx: Prisma.TransactionClient, sessionId: string, roomName: string, capacity: number) {
    const settings = this.storage();
    if (!settings || !this.available()) throw new ServiceUnavailableException('خدمة تسجيل الفصول غير مهيأة.');
    const objectKey = `classroom-recordings/${sessionId}/${roomName}.mp4`;
    const output = new EncodedFileOutput({
      fileType: EncodedFileType.MP4, filepath: objectKey, disableManifest: true,
      output: { case: 's3', value: new S3Upload({
        accessKey: settings.accessKeyId, secret: settings.secretAccessKey,
        bucket: settings.bucket, endpoint: settings.endpoint, region: settings.region, forcePathStyle: true,
      }) },
    });
    await this.livekit.create(roomName, capacity, new RoomEgress({
      room: new RoomCompositeEgressRequest({ roomName, layout: 'speaker', fileOutputs: [output] }),
    }));
    await tx.liveRecordingSegment.create({ data: { sessionId, roomName, objectKey } });
  }

  async optedIn(tx: Prisma.TransactionClient, sessionId: string) {
    return Boolean(await tx.liveRecordingSegment.findFirst({ where: { sessionId }, select: { id: true } }));
  }

  async status(sessionId: string, canManage: boolean, ended: boolean) {
    const rows = await this.prisma.liveRecordingSegment.findMany({
      where: { sessionId }, select: { id: true, state: true }, orderBy: { createdAt: 'asc' },
    });
    return {
      available: canManage && this.available(),
      enabled: rows.length > 0,
      pending: rows.some((row) => row.state === 'PENDING'),
      failed: canManage && rows.some((row) => row.state === 'FAILED'),
      parts: ended ? rows.filter((row) => row.state === 'READY').map(({ id }) => id) : [],
    };
  }

  async playback(sessionId: string, id: string) {
    const settings = this.storage();
    if (!settings) throw new ServiceUnavailableException('خدمة تشغيل التسجيلات غير مهيأة.');
    const row = await this.prisma.liveRecordingSegment.findFirst({
      where: { id, sessionId, state: 'READY' }, select: { objectKey: true },
    });
    if (!row) throw new NotFoundException('التسجيل غير متاح.');
    const url = await getSignedUrl(this.client(settings), new GetObjectCommand({
      Bucket: settings.bucket, Key: row.objectKey, ResponseContentType: 'video/mp4', ResponseContentDisposition: 'inline',
    }), { expiresIn: 300 });
    return { url };
  }

  @Cron('51 * * * * *', { name: 'live-recording-reconciliation', waitForCompletion: true })
  async reconcile(now = new Date()) {
    const settings = this.storage();
    if (!settings || !this.available()) return;
    const { url, key, secret } = this.livekit.settings();
    const egress = new EgressClient(url.replace(/^wss:/, 'https:').replace(/^ws:/, 'http:'), key, secret, { requestTimeout: 5 });
    const rows = await this.prisma.liveRecordingSegment.findMany({
      where: { state: 'PENDING' }, orderBy: { checkedAt: 'asc' }, take: 20,
      select: { id: true, roomName: true, objectKey: true, checkedAt: true, session: { select: { endAt: true } } },
    });
    for (let i = 0; i < rows.length; i += 4) {
      await Promise.all(rows.slice(i, i + 4).map(async (row) => {
        const claimed = await this.prisma.liveRecordingSegment.updateMany({
          where: { id: row.id, state: 'PENDING', checkedAt: row.checkedAt }, data: { checkedAt: now },
        });
        if (!claimed.count) return;
        try {
          const info = await egress.listEgress({ roomName: row.roomName });
          const statuses = info.filter(({ roomName }) => roomName === row.roomName).map(({ status }) => status);
          let confirmed = false;
          if (statuses.includes(EgressStatus.EGRESS_COMPLETE)) {
            const file = await this.client(settings).send(new HeadObjectCommand({
              Bucket: settings.bucket, Key: row.objectKey,
            }), { abortSignal: AbortSignal.timeout(4_000) }).catch(() => null);
            confirmed = Boolean(file?.ContentLength && file.ContentLength > 0);
          }
          const state = recordingState(statuses, confirmed, now.getTime() - row.session.endAt.getTime() >= 24 * 3_600_000);
          if (state !== 'PENDING') await this.prisma.liveRecordingSegment.updateMany({
            where: { id: row.id, state: 'PENDING' }, data: { state },
          });
        } catch {
          this.logger.warn(`تعذّر التحقق من تسجيل فصل ${row.id}`);
        }
      }));
    }
  }
}
