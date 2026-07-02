import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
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
  ) {}

  getVideoPlaybackUrl(videoId: string): { url: string; provider: string } {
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
