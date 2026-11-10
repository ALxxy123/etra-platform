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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import type { AuthUser } from '@etra/types';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { TotpCodeDto, TotpLoginDto } from './dto/auth.dto';
import { TotpService } from './totp.service';

/**
 * إدارة التحقق بخطوتين بتطبيق مصادقة — لحسابات الطاقم (الإدارة والمالية).
 *
 * محصور بهما عمداً في هذه المرحلة: هما من يملك المال وبيانات الجميع، وطالبٌ
 * يفقد جواله بلا رموز استرداد تذكرة دعم لا مكسب أمني يقابلها بعد.
 *
 * مسار الدخول نفسه (`POST /auth/verify-totp`) في `AuthController`.
 */
@ApiTags('auth')
@ApiBearerAuth()
@Roles(ROLES.ADMIN, ROLES.FINANCE)
@Controller('auth/totp')
export class TotpController {
  constructor(private readonly totp: TotpService) {}

  @Get()
  status(@CurrentUser('id') userId: string) {
    return this.totp.status(userId);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('setup')
  setup(@CurrentUser() user: AuthUser) {
    return this.totp.beginSetup({ id: user.id, email: user.email });
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('enable')
  enable(@CurrentUser('id') userId: string, @Body() dto: TotpCodeDto) {
    return this.totp.enable(userId, dto.code);
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('disable')
  async disable(@CurrentUser('id') userId: string, @Body() dto: TotpLoginDto) {
    await this.totp.disable(userId, dto.code);
    return { enabled: false };
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @HttpCode(HttpStatus.OK)
  @Post('recovery-codes')
  regenerate(@CurrentUser('id') userId: string, @Body() dto: TotpCodeDto) {
    return this.totp.regenerateRecoveryCodes(userId, dto.code);
  }

  /** أدمن يعيد ضبط حساب زميلٍ فقد جواله ورموز استرداده — لا حسابه هو. */
  @Roles(ROLES.ADMIN)
  @Delete('users/:userId')
  async adminReset(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser('id') actorId: string,
  ) {
    await this.totp.adminReset(userId, actorId);
    return { enabled: false };
  }
}
