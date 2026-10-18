/**
 * رفضٌ تجاري من البوابة — ليس عطلاً.
 *
 * تابي ترفض بعض المشترين (حدّ إنفاق، أهلية) وتشترط أن يُعامل ذلك نتيجةً لا
 * خطأ: لا تنبيه ولا سجلّ `error`، بل رسالتها المعتمدة للعميل ودعوة لطريقة دفع
 * أخرى. `PaymentsService.openGateway` يميّزه عن أعطال الشبكة.
 */
export class GatewayDeclinedError extends Error {
  constructor(
    /** سبب البوابة كما أرسلته (`not_available`، …) */
    readonly reason: string,
    /** الرسالة المعتمدة التي تُعرض للعميل كما هي */
    readonly customerMessage: string,
  ) {
    super(`gateway declined: ${reason}`);
    this.name = 'GatewayDeclinedError';
  }
}

/** A definitive request rejection: the provider did not create a checkout. */
export class GatewayRequestRejectedError extends Error {
  constructor(
    message: string,
    /** HTTP status the provider answered with (4xx), when known. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GatewayRequestRejectedError';
  }
}

/**
 * The provider answered 408/5xx: the outcome of the request is unknown and it
 * may be retried later. (Network failures surface as plain errors.)
 */
export class GatewayUnavailableError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GatewayUnavailableError';
  }
}
