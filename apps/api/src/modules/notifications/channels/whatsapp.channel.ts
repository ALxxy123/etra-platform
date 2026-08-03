import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IMessageChannel, OutboundMessage } from './message-channel.interface';
import { maskPhone } from './noop.channel';

const GRAPH_VERSION = 'v21.0';

/**
 * واتساب عبر Meta Cloud API.
 *
 * ⚠️ قيد المنصّة لا قيدنا: لا يمكن بدء محادثة بنصّ حرّ إلا داخل نافذة ٢٤ ساعة
 * من آخر رسالة أرسلها العميل. خارجها يلزم **قالب معتمد مسبقاً** من Meta،
 * ولذلك يحمل `OutboundMessage` مفتاح قالب ومتغيّراته: بلا قالب تُرفض معظم
 * رسائل التذكير والسلة المتروكة — وهي بالضبط ما نريد إرساله.
 */
@Injectable()
export class WhatsAppCloudChannel implements IMessageChannel {
  readonly name = 'WHATSAPP';
  private readonly logger = new Logger(WhatsAppCloudChannel.name);

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('WHATSAPP_TOKEN') &&
        this.config.get<string>('WHATSAPP_PHONE_ID'),
    );
  }

  async send(message: OutboundMessage): Promise<boolean> {
    if (!this.isConfigured) return false;

    const token = this.config.get<string>('WHATSAPP_TOKEN');
    const phoneId = this.config.get<string>('WHATSAPP_PHONE_ID');
    const language = this.config.get<string>('WHATSAPP_TEMPLATE_LANG') ?? 'ar';

    const body = message.templateKey
      ? {
          messaging_product: 'whatsapp',
          to: message.to,
          type: 'template',
          template: {
            name: message.templateKey,
            language: { code: language },
            components: message.variables?.length
              ? [
                  {
                    type: 'body',
                    parameters: message.variables.map((text) => ({
                      type: 'text',
                      text,
                    })),
                  },
                ]
              : undefined,
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: message.to,
          type: 'text',
          text: { body: message.text },
        };

    try {
      const res = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${phoneId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!res.ok) {
        this.logger.warn(
          `واتساب رفض الرسالة إلى ${maskPhone(message.to)} (${res.status}): ${(
            await res.text()
          ).slice(0, 200)}`,
        );
        return false;
      }
      return true;
    } catch (error) {
      // لا نرمي: الإشعار داخل المنصّة نجح، وفشل قناة خارجية لا يُسقط العملية.
      this.logger.warn(`تعذّر الاتصال بواتساب: ${String(error)}`);
      return false;
    }
  }
}
