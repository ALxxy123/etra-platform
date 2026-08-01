import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleService } from './google.service';
import { OtpService } from './otp.service';
import { TokensService } from './tokens.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    PassportModule,
    JwtModule.register({}), // الأسرار تُمرَّر عند التوقيع من TokensService
    UsersModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, TokensService, GoogleService, OtpService, JwtStrategy],
  exports: [AuthService, TokensService, OtpService],
})
export class AuthModule {}
