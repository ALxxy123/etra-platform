import { describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { GuidanceAvailabilityService } from './guidance-availability.service';
import type { SettingsService } from '../../settings/settings.service';

function service(opts: { enabled: boolean; preview?: boolean; nodeEnv?: string }) {
  const settings = { get: async () => opts.enabled } as unknown as SettingsService;
  const env: Record<string, unknown> = {
    GUIDANCE_PREVIEW: opts.preview ?? false,
    NODE_ENV: opts.nodeEnv ?? 'development',
  };
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new GuidanceAvailabilityService(settings, config);
}

describe('GuidanceAvailabilityService', () => {
  it('الافتراضي: مطفأ', async () => {
    expect(await service({ enabled: false }).source()).toBe('off');
  });

  it('المفتاح مفعّل ⇒ متاح', async () => {
    expect(await service({ enabled: true }).source()).toBe('enabled');
  });

  it('المعاينة خارج الإنتاج ⇒ متاح رغم المفتاح المطفأ', async () => {
    expect(await service({ enabled: false, preview: true }).source()).toBe('preview');
  });

  /*
   * دفاع ثانٍ: حارس الإقلاع يمنع المعاينة في الإنتاج أصلاً، لكن لو تسلّلت
   * فالمفتاح المطفأ يبقى مطفأً — للأدمن وغيره.
   */
  it('المعاينة في الإنتاج لا تتجاوز المفتاح المطفأ', async () => {
    expect(
      await service({ enabled: false, preview: true, nodeEnv: 'production' }).isAvailable(),
    ).toBe(false);
  });
});
