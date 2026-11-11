import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { LessonVideoUpload } from '@prisma/client';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CourseAccessService } from '../../courses/course-access.service';
import { VIDEO_OBJECT_STORE, type VideoObjectStore } from '../storage/video-object-store';
import { playbackSecret, videoPrefix } from '../video-config';
import { videoEvent } from '../video-events';
import { checkMasterPlaylist, RENDITION_NAME, signVariantPlaylist } from './hls-playlist';
import {
  signPlaybackToken,
  verifyPlaybackToken,
  type PlaybackClaims,
  type PlaybackScope,
} from './playback-token';

/**
 * مهلة جلسة المشاهدة. ساعتان تكفيان درساً طويلاً بتوقّفاته، والمشغّل يطلب
 * جلسة جديدة تلقائياً حين تنتهي فلا يشعر الطالب بها. وهي أيضاً أقصى ما يبقى
 * فيه رابطٌ سُرّب صالحاً. صلاحية المستخدم تُفحص مجدداً عند كل طلب قائمة؛
 * روابط الأجزاء التي صدرت بالفعل تبقى صالحة حتى نهاية مهلتها.
 */
export const WATCH_TTL_SECONDS = 2 * 60 * 60;
const REVIEW_TTL_SECONDS = 60 * 60;
const MIN_TTL_SECONDS = 60;
/** حقل `s` في رمز جلسة المعاينة: لا مستخدم خلفها. */
const PREVIEW_SUBJECT = 'guest';
/** القوائم ثابتة بعد الترميز؛ تُخزَّن قليلاً كي لا يطلب كل طالب نصّها من الحاوية. */
const PLAYLIST_CACHE_MS = 5 * 60_000;
const PLAYLIST_CACHE_MAX = 500;

export interface PlaybackSession {
  format: 'hls' | 'mp4';
  /** مسار نسبي إلى جذر الـAPI (`/lesson-videos/stream/…`) أو رابط موقّع لـMP4 */
  src: string;
  poster: string | null;
  durationSeconds: number;
  width: number | null;
  height: number | null;
  renditions: string[];
  subtitles: { language: string; label: string; src: string }[];
  expiresAt: string;
}

type Rendition = { name: string; width: number; height: number; bandwidth: number };

function renditionsOf(upload: Pick<LessonVideoUpload, 'renditions'>): Rendition[] {
  const value = upload.renditions as unknown;
  return Array.isArray(value)
    ? (value as Rendition[]).filter((r) => typeof r?.name === 'string' && RENDITION_NAME.test(r.name))
    : [];
}

export class PlaybackDenied extends ForbiddenException {}

@Injectable()
export class LessonVideoPlaybackService {
  private readonly logger = new Logger(LessonVideoPlaybackService.name);
  private readonly secret = playbackSecret(process.env);
  private readonly playlists = new Map<string, { text: string; at: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CourseAccessService,
    @Inject(VIDEO_OBJECT_STORE) private readonly store: VideoObjectStore,
  ) {}

  /**
   * جلسة مشاهدة طالب. الصلاحية تُفحص كاملةً هنا: تسجيل الدخول (الحارس العام)،
   * ثم حقّ الوصول للدرس (تسجيلٌ فعّال أو درس تجريبي)، ثم أن المقطع المعتمد هو
   * مقطع الدرس — فلا يشاهد أحدٌ رفعةً لم تُعتمد عبر هذا المسار.
   */
  async lessonSession(user: AuthUser, lessonId: string): Promise<PlaybackSession> {
    let lesson;
    let accessExpiresAt: Date | null;
    try {
      ({ lesson, accessExpiresAt } = await this.access.ensureCanAccessLessonVideo(user, lessonId));
    } catch (error) {
      videoEvent(this.logger, 'playback.denied', { lessonId, reason: 'access' });
      throw error;
    }
    if (!lesson.videoUploadId) throw new NotFoundException('لا مقطع منصة لهذا الدرس');
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: {
        id: lesson.videoUploadId,
        lessonId: lesson.id,
        provider: 'CRANL',
        status: 'APPROVED',
        processingStatus: 'READY',
      },
      include: { subtitles: true },
    });
    if (!upload) throw new NotFoundException('مقطع الدرس غير متاح للتشغيل بعد');

    const now = Math.floor(Date.now() / 1000);
    const cap = accessExpiresAt ? Math.floor(accessExpiresAt.getTime() / 1000) : Infinity;
    const expires = Math.min(now + WATCH_TTL_SECONDS, cap);
    if (expires - now < MIN_TTL_SECONDS) {
      videoEvent(this.logger, 'playback.denied', { lessonId, reason: 'expiring' });
      throw new PlaybackDenied('انتهت صلاحية وصولك إلى هذا المعسكر.');
    }
    videoEvent(this.logger, 'playback.session', { uploadId: upload.id, scope: 'watch' });
    return this.session(upload, user.id, expires, 'watch');
  }

  /**
   * جلسة مشاهدة لزائر بلا حساب — لدرس معاينة مجانية في معسكر منشور وحده.
   *
   * لا مستخدم يُفحص، فالحارس هو الدرس: `findPublicPreviewLesson` يرفض كل ما
   * ليس معاينة، و`playlist` يعيد الفحص عند كل طلب — إلغاء علامة المعاينة أو
   * سحب نشر المعسكر يُميت الجلسات المفتوحة فوراً.
   */
  async previewSession(lessonId: string): Promise<PlaybackSession> {
    const lesson = await this.access.findPublicPreviewLesson(lessonId);
    if (!lesson.videoUploadId) throw new NotFoundException('لا مقطع منصة لهذا الدرس');
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: {
        id: lesson.videoUploadId,
        lessonId: lesson.id,
        provider: 'CRANL',
        status: 'APPROVED',
        processingStatus: 'READY',
      },
      include: { subtitles: true },
    });
    if (!upload) throw new NotFoundException('مقطع الدرس غير متاح للتشغيل بعد');
    const expires = Math.floor(Date.now() / 1000) + WATCH_TTL_SECONDS;
    videoEvent(this.logger, 'playback.session', { uploadId: upload.id, scope: 'preview' });
    return this.session(upload, PREVIEW_SUBJECT, expires, 'preview');
  }

  /** معاينة مقطعٍ قبل اعتماده: الأدمن لكل رفعة، والمرشد لرفعته وحدها. */
  async reviewSession(user: AuthUser, uploadId: string): Promise<PlaybackSession> {
    const upload = await this.prisma.lessonVideoUpload.findFirst({
      where: { id: uploadId, provider: 'CRANL', status: { in: ['PENDING', 'APPROVED'] } },
      include: { subtitles: true },
    });
    if (!upload || (user.role !== ROLES.ADMIN && upload.uploadedById !== user.id)) {
      throw new NotFoundException('الرفعة غير موجودة');
    }
    if (upload.processingStatus !== 'READY') {
      throw new NotFoundException('المقطع لم يجهز للمعاينة بعد');
    }
    const expires = Math.floor(Date.now() / 1000) + REVIEW_TTL_SECONDS;
    return this.session(upload, user.id, expires, 'review');
  }

  private async session(
    upload: LessonVideoUpload & { subtitles: { language: string; label: string; key: string }[] },
    subject: string,
    expires: number,
    scope: PlaybackScope,
  ): Promise<PlaybackSession> {
    if (!this.store.isConfigured) {
      throw new ServiceUnavailableException('مزوّد تخزين المقاطع غير مهيّأ.');
    }
    const ttl = expires - Math.floor(Date.now() / 1000);
    const renditions = renditionsOf(upload);
    const top = renditions[0];
    const meta = (upload.sourceMeta ?? {}) as { width?: number; height?: number };
    let src: string;
    if (upload.playbackFormat === 'hls' && upload.manifestKey) {
      const token = signPlaybackToken({ u: upload.id, s: subject, e: expires, k: scope }, this.secret);
      src = `/lesson-videos/stream/${token}/master.m3u8`;
    } else if (upload.playbackFormat === 'mp4' && upload.originalKey) {
      const webm = /\.webm$/i.test(upload.fileName);
      src = await this.store.presignGet(upload.originalKey, ttl, {
        contentType: webm ? 'video/webm' : 'video/mp4',
        contentDisposition: 'inline',
      });
    } else {
      throw new NotFoundException('المقطع غير جاهز للتشغيل');
    }
    const poster = upload.thumbnailKey
      ? await this.store.presignGet(upload.thumbnailKey, ttl, { contentType: 'image/jpeg' })
      : null;
    const subtitles = await Promise.all(
      upload.subtitles.map(async (subtitle) => ({
        language: subtitle.language,
        label: subtitle.label,
        src: await this.store.presignGet(subtitle.key, ttl, {
          contentType: 'text/vtt; charset=utf-8',
        }),
      })),
    );
    return {
      format: upload.playbackFormat === 'hls' ? 'hls' : 'mp4',
      src,
      poster,
      durationSeconds: upload.durationSeconds,
      width: top?.width ?? meta.width ?? null,
      height: top?.height ?? meta.height ?? null,
      renditions: renditions.map((r) => r.name),
      subtitles,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  /**
   * قائمة HLS لجلسة: `master.m3u8` أو `<جودة>/index.m3u8`.
   *
   * الرمز وحده لا يكفي: يُفحص معه أن المقطع ما زال كما كان حين صدرت الجلسة —
   * معتمداً ومقطعَ درسه (للطالب)، أو قيد المراجعة (للمعاينة). مقطعٌ استُبدل
   * أو رُفض تموت جلساته فوراً ولا تنتظر مهلتها.
   */
  async playlist(token: string, rendition: string | null): Promise<string> {
    const verified = verifyPlaybackToken(token, this.secret);
    if ('problem' in verified) {
      videoEvent(this.logger, 'playback.denied', { reason: verified.problem });
      throw new PlaybackDenied(
        verified.problem === 'expired' ? 'انتهت جلسة المشاهدة — أعد تحميل الدرس.' : 'رابط تشغيل غير صالح.',
      );
    }
    const { claims } = verified;
    const upload = await this.prisma.lessonVideoUpload.findUnique({
      where: { id: claims.u },
      include: { activeIn: { select: { id: true, deletedAt: true } } },
    });
    const live =
      upload &&
      upload.provider === 'CRANL' &&
      upload.processingStatus === 'READY' &&
      upload.playbackFormat === 'hls' &&
      upload.manifestKey &&
      (claims.k === 'review'
        ? upload.status === 'PENDING' || upload.status === 'APPROVED'
        : upload.status === 'APPROVED' && upload.activeIn && !upload.activeIn.deletedAt);
    if (!live) {
      videoEvent(this.logger, 'playback.denied', { uploadId: claims.u, reason: 'unavailable' });
      throw new NotFoundException('المقطع لم يعد متاحاً');
    }
    if (claims.k === 'preview') {
      // لا مستخدم خلف الجلسة: الدرس نفسه هو الصلاحية، ويُعاد فحصه هنا.
      const lesson = await this.access.findPublicPreviewLesson(upload.activeIn!.id);
      if (lesson.videoUploadId !== upload.id) throw new NotFoundException('المقطع لم يعد متاحاً');
      return this.renderPlaylist(upload, claims, rendition);
    }
    // A signed bearer URL is required for Safari, but it must not preserve a
    // revoked entitlement or a disabled account for the full session lifetime.
    const user = await this.prisma.user.findFirst({
      where: { id: claims.s, deletedAt: null, status: 'ACTIVE' },
      select: { id: true, email: true, fullName: true, role: true },
    });
    if (!user) throw new PlaybackDenied('لم تعد جلسة المشاهدة صالحة.');
    if (claims.k === 'watch') {
      const { lesson } = await this.access.ensureCanAccessLessonVideo(user, upload.activeIn!.id);
      if (lesson.videoUploadId !== upload.id) throw new NotFoundException('المقطع لم يعد متاحاً');
    } else if (user.role !== ROLES.ADMIN && (user.role !== ROLES.MENTOR || upload.uploadedById !== user.id)) {
      throw new PlaybackDenied('لم تعد لديك صلاحية معاينة هذا المقطع.');
    }
    return this.renderPlaylist(upload, claims, rendition);
  }

  /** نصّ القائمة بعد أن حُسمت الصلاحية — مشتركٌ بين الطالب والمراجِع والزائر. */
  private async renderPlaylist(
    upload: LessonVideoUpload,
    claims: PlaybackClaims,
    rendition: string | null,
  ): Promise<string> {
    const names = new Set(renditionsOf(upload).map((r) => r.name));
    const base = upload.manifestKey!.slice(0, upload.manifestKey!.lastIndexOf('/') + 1);
    if (!base.startsWith(videoPrefix(upload.id))) throw new NotFoundException('المقطع لم يعد متاحاً');

    if (rendition === null) {
      return checkMasterPlaylist(await this.readCached(upload.manifestKey!), names);
    }
    if (!names.has(rendition)) throw new NotFoundException('جودة غير موجودة');
    const ttl = Math.max(1, claims.e - Math.floor(Date.now() / 1000));
    const text = await this.readCached(`${base}${rendition}/index.m3u8`);
    return signVariantPlaylist(text, (file) =>
      this.store.presignGet(`${base}${rendition}/${file}`, ttl, {
        contentType: file.endsWith('.m4s') ? 'video/iso.segment' : 'video/mp4',
      }),
    );
  }

  private async readCached(key: string): Promise<string> {
    const hit = this.playlists.get(key);
    if (hit && Date.now() - hit.at < PLAYLIST_CACHE_MS) return hit.text;
    let text: string;
    try {
      text = await this.store.readText(key);
    } catch {
      videoEvent(this.logger, 'storage.error', { op: 'readPlaylist' });
      this.logger.error('تعذّرت قراءة قائمة HLS');
      throw new ServiceUnavailableException('تعذّر تحميل المقطع مؤقتاً. أعد المحاولة.');
    }
    if (this.playlists.size >= PLAYLIST_CACHE_MAX) {
      const oldest = this.playlists.keys().next().value;
      if (oldest) this.playlists.delete(oldest);
    }
    this.playlists.set(key, { text, at: Date.now() });
    return text;
  }
}
