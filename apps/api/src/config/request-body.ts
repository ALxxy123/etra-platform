import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';

export function configureRequestBodyParsing(app: NestExpressApplication): void {
  // Only announcement imports and lab documents get the larger JSON allowance.
  // Mount every scoped parser before the global parser; otherwise an earlier
  // 100kb parser rejects a later scope before it gets its own allowance.
  app.use('/api/announcements/admin', express.json({ limit: '2mb' }));
  app.use('/api/guidance-labs', express.json({ limit: '2mb' }));
  // Nest checks parser names without their mount paths. The scoped jsonParser
  // above suppresses its automatic global parser, leaving other bodies undefined.
  // Register through Nest explicitly so ordinary requests retain the 100kb limit
  // and payment webhooks retain rawBody for signature verification.
  app.useBodyParser('json');
}
