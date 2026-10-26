import { Module } from '@nestjs/common';
import { GuidanceMailRelay } from './guidance-mail.relay';

/** بريد انتقالات الإرشاد: ناقل من إشعارات الطلاب إلى صندوق رسائل الرحلة. */
@Module({
  providers: [GuidanceMailRelay],
  exports: [GuidanceMailRelay],
})
export class GuidanceMailModule {}
