import { Module } from '@nestjs/common';
import { MentorReportsController, ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  controllers: [ReportsController, MentorReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
