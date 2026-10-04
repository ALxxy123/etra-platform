import { Module } from '@nestjs/common';
import {
  AmbassadorProgramController,
  AmbassadorsController,
} from './ambassadors.controller';
import { AmbassadorsService } from './ambassadors.service';

@Module({
  controllers: [AmbassadorsController, AmbassadorProgramController],
  providers: [AmbassadorsService],
  exports: [AmbassadorsService],
})
export class AmbassadorsModule {}
