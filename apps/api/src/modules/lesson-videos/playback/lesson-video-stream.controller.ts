import { Controller, Get, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public } from '../../../common/decorators/public.decorator';
import { RENDITION_NAME } from './hls-playlist';
import { LessonVideoPlaybackService } from './lesson-video-playback.service';

/**
 * قوائم HLS لجلسات المشاهدة — **بلا** حارس JWT لكن ليست عامة.
 *
 * مشغّل Safari المدمج لا يرسل ترويسة الدخول مع طلبات القوائم، فالتفويض في
 * الرابط (`:token`، موقّعٌ ومؤقّت — `playback-token.ts`). ولا شيء يُخدَم هنا
 * إلا نصوص القوائم الصغيرة: الأجزاء تُجلب من الحاوية مباشرةً بروابط موقّعة.
 *
 * `@Res()` لا قيمة مُعادة: `TransformInterceptor` العام يلفّ كل استجابة في
 * `{ success, data }`، وقائمة HLS ملفوفةً بـJSON لا يقرؤها أي مشغّل.
 * و`no-store`/`no-referrer`: القائمة تحمل روابط موقّعة، فلا تُخزَّن في وسيط.
 */
@ApiExcludeController()
@Public()
@Throttle({ default: { ttl: 60_000, limit: 240 } })
@Controller('lesson-videos/stream')
export class LessonVideoStreamController {
  constructor(private readonly playback: LessonVideoPlaybackService) {}

  @Get(':token/master.m3u8')
  async master(@Param('token') token: string, @Res() res: Response): Promise<void> {
    send(res, await this.playback.playlist(token, null));
  }

  @Get(':token/:rendition/index.m3u8')
  async variant(
    @Param('token') token: string,
    @Param('rendition') rendition: string,
    @Res() res: Response,
  ): Promise<void> {
    send(res, await this.playback.playlist(token, RENDITION_NAME.test(rendition) ? rendition : '-'));
  }
}

function send(res: Response, playlist: string): void {
  res
    .status(200)
    .set({
      'Content-Type': 'application/vnd.apple.mpegurl',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    .send(playlist);
}
