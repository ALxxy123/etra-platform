import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CreateVideoUploadResult,
  IVideoProvider,
} from './video-provider.interface';

interface BunnyCreateVideoResponse {
  guid: string;
}

/** مزوّد فيديو Bunny.net Stream */
@Injectable()
export class BunnyVideoProvider implements IVideoProvider {
  readonly name = 'BUNNY';
  private readonly logger = new Logger(BunnyVideoProvider.name);

  constructor(private readonly config: ConfigService) {}

  getPlaybackUrl(videoId: string): string {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    // رابط التضمين الرسمي لـ Bunny Stream
    return `https://iframe.mediadelivery.net/embed/${libraryId ?? 'LIBRARY'}/${videoId}`;
  }

  async createUpload(title: string): Promise<CreateVideoUploadResult> {
    const libraryId = this.config.get<string>('BUNNY_STREAM_LIBRARY_ID');
    const apiKey = this.config.get<string>('BUNNY_STREAM_API_KEY');
    if (!libraryId || !apiKey) {
      throw new Error('Bunny.net غير مهيّأ (LIBRARY_ID/API_KEY)');
    }

    const res = await fetch(
      `https://video.bunnycdn.com/library/${libraryId}/videos`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', AccessKey: apiKey },
        body: JSON.stringify({ title }),
      },
    );
    if (!res.ok) {
      this.logger.error(`Bunny createUpload failed: ${res.status}`);
      throw new Error('فشل تهيئة رفع الفيديو');
    }
    const video = (await res.json()) as BunnyCreateVideoResponse;
    return {
      videoId: video.guid,
      uploadUrl: `https://video.bunnycdn.com/library/${libraryId}/videos/${video.guid}`,
      headers: { AccessKey: apiKey },
    };
  }
}
