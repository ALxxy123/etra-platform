import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  MESSAGE_CHANNEL,
  type IMessageChannel,
} from './channels/message-channel.interface';
import { maskPhone } from './channels/noop.channel';

/**
 * إرسال رسالة إلى مستخدم على قناة خارج المنصّة.
 *
 * كل من يحتاج تذكيراً أو استرجاع سلة يستدعي هذا، لا المزوّد مباشرة — فتبديل
 * واتساب بـSMS لاحقاً لا يمسّ إلا سطر الإعداد.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(MESSAGE_CHANNEL) private readonly channel: IMessageChannel,
  ) {}

  get isEnabled(): boolean {
    return this.channel.isConfigured;
  }

  /**
   * @returns هل غادرت الرسالة إلى المزوّد؟ `false` حين لا قناة مهيّأة أو لا
   * رقم للمستخدم — وكلاهما حالة طبيعية لا خطأ.
   */
  async sendToUser(
    userId: string,
    message: { text: string; templateKey?: string; variables?: string[] },
    expectedPhone?: string,
  ): Promise<boolean> {
    if (!this.channel.isConfigured) return false;

    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { phone: true },
    });
    const to = user?.phone ? toInternational(user.phone) : null;
    if (!to || (expectedPhone !== undefined && to !== expectedPhone)) return false;

    const sent = await this.channel.send({ to, ...message });
    if (sent) {
      this.logger.log(`رسالة ${this.channel.name} إلى ${maskPhone(to)}`);
    }
    return sent;
  }
}

/**
 * أرقام إترا سعودية ومخزَّنة بأشكال مختلفة (`05…`، `+9665…`، `9665…`).
 * المزوّدون يطلبونها بصيغة دولية بلا `+`.
 */
export function toInternational(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (/^9665\d{8}$/.test(digits)) return digits;
  if (/^05\d{8}$/.test(digits)) return `966${digits.slice(1)}`;
  if (/^5\d{8}$/.test(digits)) return `966${digits}`;
  return null;
}
