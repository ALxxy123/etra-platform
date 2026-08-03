import { Injectable, Logger } from '@nestjs/common';
import type { IMessageChannel, OutboundMessage } from './message-channel.interface';

/**
 * القناة الافتراضية: لا ترسل شيئاً.
 *
 * وجودها يعني أن بقية الكود يستدعي `send()` دائماً بلا فحص شرطي، فتفعيل
 * واتساب أو SMS لاحقاً لا يمسّ إلا سطر الإعداد.
 */
@Injectable()
export class NoopMessageChannel implements IMessageChannel {
  readonly name = 'NONE';
  readonly isConfigured = false;
  private readonly logger = new Logger(NoopMessageChannel.name);

  async send(message: OutboundMessage): Promise<boolean> {
    this.logger.debug(
      `لا قناة رسائل مهيّأة — لم تُرسل رسالة إلى ${maskPhone(message.to)}.`,
    );
    return false;
  }
}

/** لا يُكتب رقم كامل في السجلات. */
export function maskPhone(phone: string): string {
  return phone.length <= 4 ? '***' : `${phone.slice(0, 4)}***${phone.slice(-2)}`;
}
