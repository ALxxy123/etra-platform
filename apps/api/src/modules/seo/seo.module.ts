import { Module } from '@nestjs/common';
import { SeoService } from './seo.service';

/**
 * لا يحوي controller عمداً: `robots.txt` و`sitemap.xml` يُقدَّمان من
 * `serveWebApp` في main.ts. السبب أن مُلتقط مسارات الواجهة يُسجَّل في express
 * **قبل** مسارات Nest، فأي مسار Nest خارج بادئة `/api` يبقى محجوباً خلفه.
 */
@Module({
  providers: [SeoService],
  exports: [SeoService],
})
export class SeoModule {}
