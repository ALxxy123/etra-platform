import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';

export function configureRequestBodyParsing(app: NestExpressApplication): void {
  // قوائم Excel محدودة بـ٢٬٠٠٠ صف؛ الحد الأكبر محصور بطلبات إدارة الإعلانات.
  app.use('/api/announcements/admin', express.json({ limit: '2mb' }));
  // Nest checks parser names without their mount paths. The scoped jsonParser
  // above suppresses its automatic global parser, leaving other bodies undefined.
  // Register through Nest explicitly so ordinary requests retain the 100kb limit
  // and payment webhooks retain rawBody for signature verification.
  app.useBodyParser('json');
}
