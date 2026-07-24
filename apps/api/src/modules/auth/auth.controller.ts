import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AUTH } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuthService, type AuthResult } from './auth.service';
import {
  BootstrapAdminDto,
  LoginDto,
  RegisterDto,
  RequestResetDto,
  ResetPasswordDto,
} from './dto/auth.dto';

const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('bootstrap-admin')
  async bootstrapAdmin(
    @Body() dto: BootstrapAdminDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.bootstrapAdmin(dto, this.meta(req));
    return this.respondWithSession(res, result);
  }

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto, this.meta(req));
    return this.respondWithSession(res, result);
  }

  @Public()
  // حدّ ضيّق ضد تخمين كلمات المرور — الحدّ العام (120/دقيقة) واسع جداً لتسجيل الدخول
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto, this.meta(req));
    return this.respondWithSession(res, result);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[AUTH.REFRESH_COOKIE_NAME] as string | undefined;
    const result = await this.authService.refresh(raw ?? '');
    return this.respondWithSession(res, result);
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = req.cookies?.[AUTH.REFRESH_COOKIE_NAME] as string | undefined;
    await this.authService.logout(raw);
    res.clearCookie(AUTH.REFRESH_COOKIE_NAME, this.cookieOptions());
    return { success: true };
  }

  @Get('me')
  me(@CurrentUser() user: unknown) {
    return user;
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('request-reset')
  async requestReset(@Body() dto: RequestResetDto) {
    await this.authService.requestPasswordReset(dto.email);
    // رسالة موحّدة لعدم كشف وجود البريد
    return { message: 'إن كان البريد مسجلاً فستصلك رسالة إعادة التعيين' };
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  async resetPassword(@Body() dto: ResetPasswordDto) {
    await this.authService.resetPassword(dto);
    return { message: 'تم تغيير كلمة المرور بنجاح' };
  }

  // ---- helpers ----

  private respondWithSession(
    res: Response,
    result: AuthResult,
  ): { user: AuthResult['user']; accessToken: string } {
    res.cookie(
      AUTH.REFRESH_COOKIE_NAME,
      result.refreshToken,
      this.cookieOptions(REFRESH_COOKIE_MAX_AGE),
    );
    return { user: result.user, accessToken: result.accessToken };
  }

  private cookieOptions(maxAge?: number) {
    // الواجهة تُقدَّم من نفس أصل الـAPI ⇒ `lax` يكفي ويحمي من CSRF.
    // إن استُضيفت الواجهة على دومين آخر يلزم COOKIE_SAMESITE=none (مع HTTPS)،
    // وإلا لن يرسل المتصفح كوكي التجديد وستنقطع الجلسة عند كل تحديث صفحة.
    const isProduction = process.env.NODE_ENV === 'production';
    const sameSite = (process.env.COOKIE_SAMESITE ?? 'lax') as
      | 'none'
      | 'lax'
      | 'strict';
    return {
      httpOnly: true,
      secure: isProduction || sameSite === 'none',
      sameSite,
      path: '/api/auth',
      ...(maxAge ? { maxAge } : {}),
    };
  }

  private meta(req: Request): { userAgent?: string; ipAddress?: string } {
    return {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    };
  }
}
