import { describe, expect, it } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { GuidanceAvailabilityService } from './guidance-availability.service';
import type { SettingsService } from '../../settings/settings.service';
import { SETTINGS_CATALOG } from '../../settings/settings.catalog';

function service(opts: { enabled: boolean; preview?: boolean; nodeEnv?: string; legacyEnabled?: boolean }) {
  const settings = { get: async (key: string) => key === 'guidance.service.enabled' ? opts.enabled : key === 'guidance.enabled' ? !!opts.legacyEnabled : undefined } as unknown as SettingsService;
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

  /*
   * أمان الرجوع: الإصدارات ≤1.51.1 تفتح الإرشاد للجميع إن كان `guidance.enabled`
   * مفعّلاً. هذه النسخة لا تقرؤه ولا تكتبه، فلا يُفعَّل أبداً بتشغيلها.
   */
  it('المفتاح القديم guidance.enabled لا يفتح الإرشاد', async () => {
    expect(await service({ enabled: false, legacyEnabled: true }).source()).toBe('off');
  });

  it('الكتالوج لا يعرض المفتاح القديم للتعديل', () => {
    expect(Object.keys(SETTINGS_CATALOG)).not.toContain('guidance.enabled');
    expect(SETTINGS_CATALOG['guidance.service.enabled'].default).toBe(false);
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
