import { ConnectionError, ConnectionErrorReason } from "livekit-client";

/** Never expose SDK messages: they can include signalling URLs and bearer tokens. */
export function classroomFailure(error: Error): string {
  if (error instanceof ConnectionError) {
    switch (error.reason) {
      case ConnectionErrorReason.NotAllowed:
        return "رُفض اتصال الفصل. تحقق من الوصول ثم اطلب دخولاً جديداً.";
      case ConnectionErrorReason.ServerUnreachable:
      case ConnectionErrorReason.WebSocket:
        return "تعذّر الوصول إلى خادم البث. تحقق من الشبكة ثم أعد الدخول.";
      case ConnectionErrorReason.Timeout:
        return "انتهت مهلة اتصال البث. تحقق من الشبكة ثم أعد الدخول.";
      case ConnectionErrorReason.Cancelled:
        return "توقفت محاولة الاتصال. أعد الدخول إلى الفصل.";
      case ConnectionErrorReason.ServiceNotFound:
        return "خدمة البث غير متاحة على العنوان المهيأ. تواصل مع الإدارة.";
    }
  }
  return "حدث خطأ في اتصال الفصل. تحقق من الشبكة أو الأجهزة ثم أعد الدخول.";
}
