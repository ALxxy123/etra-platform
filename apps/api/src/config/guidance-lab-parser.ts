import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureRequestBodyParsing } from './request-body';

/** Backwards-compatible entry point; all scoped parsers share one ordering. */
export function configureGuidanceLabParser(app: NestExpressApplication): void {
  configureRequestBodyParsing(app);
}
