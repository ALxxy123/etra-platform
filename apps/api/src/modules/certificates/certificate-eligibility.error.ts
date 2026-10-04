import { BadRequestException } from '@nestjs/common';

/** Expected deferral, rather than a queue infrastructure failure. */
export class CertificateEligibilityError extends BadRequestException {
  constructor(message: string) {
    super(message);
  }
}
