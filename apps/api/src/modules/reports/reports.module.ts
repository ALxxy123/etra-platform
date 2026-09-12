import { Module } from '@nestjs/common';
import {
  LearningReportsController,
  MentorReportsController,
  ReportsController,
} from './reports.controller';
import { LearningReportsService } from './learning-reports.service';
import { ReportsService } from './reports.service';

@Module({
  controllers: [
    ReportsController,
    LearningReportsController,
    MentorReportsController,
  ],
  providers: [ReportsService, LearningReportsService],
  exports: [ReportsService, LearningReportsService],
})
export class ReportsModule {}
