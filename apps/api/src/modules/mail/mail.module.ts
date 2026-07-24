import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';

/**
 * وحدة عامة: البريد يُستدعى من الدفع والمصادقة والاشتراكات،
 * فتسجيلها globally يجنّب حقنها يدوياً في كل وحدة.
 */
@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
