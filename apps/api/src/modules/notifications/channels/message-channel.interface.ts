export const MESSAGE_CHANNEL = Symbol('MESSAGE_CHANNEL');

export interface OutboundMessage {
  /** رقم الجوال بصيغة دولية بلا `+` (مثل 9665xxxxxxxx). */
  to: string;
  /** نصّ الرسالة — يُستعمل في القنوات التي تسمح بالنصّ الحرّ. */
  text: string;
  /**
   * اسم القالب المعتمد لدى المزوّد. واتساب لا يسمح ببدء محادثة بنصّ حرّ إلا
   * داخل نافذة ٢٤ ساعة من آخر رسالة للعميل — خارجها يلزم قالب معتمد مسبقاً.
   */
  templateKey?: string;
  /** متغيّرات القالب بالترتيب الذي اعتُمد به. */
  variables?: string[];
}

/**
 * قناة رسائل خارج المنصّة (واتساب/SMS).
 *
 * منفصلة عن `NotificationsService` عمداً: ذاك يكتب إشعاراً داخل المنصّة
 * ويبثّه لحظياً، وهذه تخرج إلى شبكة طرف ثالث قد تفشل أو تكلّف مالاً. خلطهما
 * يجعل فشل مزوّد خارجي يُسقط إشعاراً داخلياً كان سينجح.
 */
export interface IMessageChannel {
  readonly name: string;
  /** هل المزوّد مهيّأ فعلاً؟ متى كان `false` لا يُحاوَل الإرسال أصلاً. */
  readonly isConfigured: boolean;
  /** @returns هل غادرت الرسالة إلى المزوّد؟ لا يرمي — الإشعار الداخلي أهمّ. */
  send(message: OutboundMessage): Promise<boolean>;
}
