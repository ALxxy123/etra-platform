import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AuthUser } from '@etra/types';
import { CourseAccessService } from '../courses/course-access.service';
import {
  VIDEO_PROVIDER,
  type IVideoProvider,
} from './providers/video-provider.interface';
import {
  FILE_STORAGE,
  type IFileStorage,
} from './providers/file-storage.interface';

@Injectable()
export class StorageService {
  constructor(
    @Inject(VIDEO_PROVIDER) private readonly video: IVideoProvider,
    @Inject(FILE_STORAGE) private readonly files: IFileStorage,
    private readonly access: CourseAccessService,
  ) {}

  async getVideoPlaybackUrl(
    videoId: string,
    user: AuthUser,
  ): Promise<{ url: string; provider: string }> {
    await this.access.ensureCanAccessVideo(user, videoId);
    return { url: this.video.getPlaybackUrl(videoId), provider: this.video.name };
  }

  createVideoUpload(title: string) {
    return this.video.createUpload(title);
  }

  async createFileUpload(fileName: string, contentType: string) {
    const key = `${randomUUID()}-${fileName}`;
    const uploadUrl = await this.files.getUploadUrl(key, contentType);
    return { key, uploadUrl, publicUrl: this.files.getPublicUrl(key) };
  }
}
