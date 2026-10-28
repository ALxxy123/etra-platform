import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../../settings/settings.service';

export type GuidanceAvailabilitySource = 'enabled' | 'preview' | 'off';

/**
 * الإتاحة الفعلية لـ«إرشاد إترا» — مصدر واحد يقرؤه الحارس والواجهة معاً.
 *
 * - `guidance.service.enabled = true` ⇒ متاح (قرار تشغيل من لوحة الأدمن). المفتاح
 *   القديم `guidance.enabled` مهمَل عمداً: تقرؤه الإصدارات السابقة وحدها، فيبقى
 *   مطفأً ويبقى الرجوع إليها مغلقاً (انظر settings.catalog.ts).
 * - وإلا: معاينة `GUIDANCE_PREVIEW` خارج الإنتاج ⇒ متاح. عزل بيئتها مُثبت عند
 *   الإقلاع (`config/guidance-preview.ts`)، وشرط الإنتاج يُعاد هنا دفاعاً ثانياً.
 * - وإلا ⇒ مطفأ **للجميع**، الأدمن مثل غيره.
 */
@Injectable()
export class GuidanceAvailabilityService {
  constructor(
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
  ) {}

  async source(): Promise<GuidanceAvailabilitySource> {
    if (await this.settings.get('guidance.service.enabled')) return 'enabled';
    if (this.previewActive()) return 'preview';
    return 'off';
  }

  async isAvailable(): Promise<boolean> {
    return (await this.source()) !== 'off';
  }

  private previewActive(): boolean {
    return (
      String(this.config.get('GUIDANCE_PREVIEW')) === 'true' &&
      this.config.get<string>('NODE_ENV') !== 'production'
    );
  }
}
