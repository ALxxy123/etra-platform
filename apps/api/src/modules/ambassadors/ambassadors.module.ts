import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import {
  AmbassadorProgramController,
  AmbassadorsController,
} from './ambassadors.controller';
import { AmbassadorsService } from './ambassadors.service';

@Module({
  imports: [AuthModule],
  controllers: [AmbassadorsController, AmbassadorProgramController],
  providers: [AmbassadorsService],
  exports: [AmbassadorsService],
})
export class AmbassadorsModule {}
