import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
export function configureGuidanceLabParser(app: NestExpressApplication): void {
  app.use('/api/guidance-labs', express.json({ limit: '2mb' }));
  // Route-scoped jsonParser otherwise makes ExpressAdapter skip its default.
  // Nest's explicit global parser retains the default limit and rawBody capture.
  app.useBodyParser('json');
}
