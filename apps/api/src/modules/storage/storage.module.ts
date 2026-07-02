import { Module } from '@nestjs/common';
import { CoursesModule } from '../courses/courses.module';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';
import { VIDEO_PROVIDER } from './providers/video-provider.interface';
import { FILE_STORAGE } from './providers/file-storage.interface';
import { BunnyVideoProvider } from './providers/bunny.provider';
import { R2Storage } from './providers/r2.storage';

@Module({
  imports: [CoursesModule],
  controllers: [StorageController],
  providers: [
    StorageService,
    { provide: VIDEO_PROVIDER, useClass: BunnyVideoProvider },
    { provide: FILE_STORAGE, useClass: R2Storage },
  ],
  exports: [StorageService],
})
export class StorageModule {}
