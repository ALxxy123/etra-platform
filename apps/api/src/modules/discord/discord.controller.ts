import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { DiscordAccessService } from './discord-access.service';
import { DISCORD_STATE_TTL_MS, DiscordOAuthService } from './discord-oauth.service';
import { ConnectDiscordDto } from './dto/discord.dto';

export const DISCORD_STATE_COOKIE = 'etra_discord_oauth';
/** الكوكي لا يُرسل إلا لمسارات Discord — لا يصل بقية الـAPI. */
const DISCORD_COOKIE_PATH = '/api/integrations/discord';

/**
 * ربط حساب الطالب بـDiscord ودخول البث.
 *
 * كل مسار هنا (عدا العودة) يمرّ بـ`JwtAuthGuard` العام، والعودة تتعرّف على
 * المستخدم من `state` المحفوظ في الخادم لا من أي معامل يرسله المتصفح.
 */
@ApiTags('integrations/discord')
@ApiBearerAuth()
@Controller('integrations/discord')
export class DiscordController {
  constructor(
    private readonly oauth: DiscordOAuthService,
    private readonly access: DiscordAccessService,
    private readonly config: ConfigService,
  ) {}

  /** يعيد رابط التفويض ويضع كوكي الـstate على هذا المتصفح. */
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('connect')
  async connect(
    @CurrentUser('id') userId: string,
    @Body() dto: ConnectDiscordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { url, state } = await this.oauth.start(userId, dto.courseId ?? null);
    res.cookie(DISCORD_STATE_COOKIE, state, {
      ...this.cookieOptions(),
      maxAge: DISCORD_STATE_TTL_MS,
    });
    return { url };
  }

  /**
   * عودة Discord — تنقّل متصفح، فالنتيجة إعادة توجيه لا JSON. الوجهة من قائمة
   * مسموحة على أصل الواجهة، ولا يُقرأ أي رابط عودة من الطلب.
   */
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Get('callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const cookieState = req.cookies?.[DISCORD_STATE_COOKIE] as string | undefined;
    res.clearCookie(DISCORD_STATE_COOKIE, this.cookieOptions());
    const result = await this.oauth.complete({
      code: typeof code === 'string' ? code : undefined,
      state: typeof state === 'string' ? state : undefined,
      error: typeof error === 'string' ? error : undefined,
      cookieState,
    });
    const web = (this.config.get<string>('WEB_ORIGIN') ?? 'http://localhost:3000').replace(/\/$/, '');
    return res.redirect(`${web}${result.returnPath}?discord=${result.outcome}`);
  }

  @Get('account')
  account(@CurrentUser('id') userId: string) {
    return this.access.accountView(userId);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @HttpCode(HttpStatus.OK)
  @Post('account/resync')
  resync(@CurrentUser('id') userId: string) {
    return this.access.resyncAccount(userId);
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Delete('account')
  unlink(@CurrentUser('id') userId: string) {
    return this.access.unlink(userId);
  }

  /** هل للمعسكر مجتمع Discord، وهل الطالب مربوط؟ بلا أي معرّف Discord. */
  @Get('bootcamps/:courseId/status')
  status(
    @CurrentUser('id') userId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.access.courseStatus(userId, courseId);
  }

  /**
   * «دخول البث المباشر»: صلاحية ← ربط ← عضوية ← دور ← رابط القناة.
   * المعسكر وحده من العميل؛ السيرفر والدور والقناة من إعداده المحفوظ.
   */
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @HttpCode(HttpStatus.OK)
  @Post('bootcamps/:courseId/live-access')
  liveAccess(
    @CurrentUser('id') userId: string,
    @Param('courseId', ParseUUIDPipe) courseId: string,
  ) {
    return this.access.liveAccess(userId, courseId);
  }

  private cookieOptions() {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      // يجب أن يعود مع التنقّل القادم من discord.com.
      sameSite: 'lax' as const,
      path: DISCORD_COOKIE_PATH,
    };
  }
}
