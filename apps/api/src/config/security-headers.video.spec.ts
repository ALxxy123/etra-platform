import { describe, expect, it } from 'vitest';
import { buildBaseDirectives, resolveCspHosts, videoStorageOrigins } from './security-headers';

describe('CSP لحاوية المقاطع (CranL Storage)', () => {
  const env = {
    VIDEO_S3_ENDPOINT: 'https://acc123.r2.cloudflarestorage.com',
    VIDEO_S3_BUCKET: 'etra-videos-x1',
  } as NodeJS.ProcessEnv;

  it('بلا إعداد لا يُفتح أي أصل جديد', () => {
    expect(videoStorageOrigins({} as NodeJS.ProcessEnv)).toEqual([]);
    const hosts = resolveCspHosts({} as NodeJS.ProcessEnv);
    expect(hosts.connect.join(' ')).not.toContain('r2.cloudflarestorage.com/etra-videos');
  });

  it('يسمح برفع الأجزاء وجلب HLS والصورة المصغّرة من واجهة S3 بشكليها', () => {
    const origins = videoStorageOrigins(env);
    expect(origins).toEqual([
      'https://acc123.r2.cloudflarestorage.com',
      'https://etra-videos-x1.acc123.r2.cloudflarestorage.com',
    ]);
    const directives = buildBaseDirectives(env);
    for (const origin of origins) {
      expect(directives['connect-src']).toContain(origin);
      expect(directives['img-src']).toContain(origin);
      expect(directives['media-src']).toContain(origin);
    }
    // hls.js يبني مصدر الوسائط من blob:.
    expect(directives['media-src']).toContain('blob:');
  });

  it('نطاق CDN العام للحاوية لا يُضاف — المقاطع لا تُقرأ منه', () => {
    const directives = buildBaseDirectives({
      ...env,
      // وُضع خطأً في نطاق العرض: لا يدخل CSP من هذا الطريق.
      R2_PUBLIC_URL: undefined,
    } as NodeJS.ProcessEnv);
    expect((directives['connect-src'] ?? []).join(' ')).not.toContain('storage-etra-videos.cranl.net');
  });
});
