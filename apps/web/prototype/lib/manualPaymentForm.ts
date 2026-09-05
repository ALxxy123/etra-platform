/**
 * منطق نموذج تسجيل التحويل البنكي — مستخرَج من `.tsx` ليكون قابلاً للاختبار.
 *
 * القيود هنا **تطابق** `recordManualPaymentSchema` على الخادم. تباعُدهما يعني
 * نموذجاً يقبل ما يرفضه الخادم، فيظهر الخطأ بعد الإرسال بلا تفسير في الحقل.
 */

export type ManualPaymentForm = {
  studentId: string
  courseId: string
  /** نصّ لا رقم: قيمة حقل `<input>` نصّية دائماً. */
  amount: string
  reference: string
  /** `YYYY-MM-DD` من حقل التاريخ. */
  transferredAt: string
  note: string
}

export type ManualPaymentPayload = {
  studentId: string
  courseId: string
  amount: number
  reference: string
  transferredAt: string
  note?: string
}

export type ManualPaymentResult =
  | { ok: true; value: ManualPaymentPayload }
  | { ok: false; errors: Record<string, string> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function validateManualPayment(
  form: ManualPaymentForm,
): ManualPaymentResult {
  const errors: Record<string, string> = {}

  if (!UUID.test(form.studentId.trim())) {
    errors.studentId = 'اختر الطالب من القائمة.'
  }
  if (!UUID.test(form.courseId.trim())) {
    errors.courseId = 'اختر المعسكر من القائمة.'
  }

  const amount = Number(form.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    errors.amount = 'أدخل مبلغاً أكبر من صفر.'
  } else if (amount > 1_000_000) {
    errors.amount = 'المبلغ أكبر من الحدّ المسموح.'
  }

  if (Number.isFinite(amount) && Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) errors.amount = 'المبلغ يقبل منزلتين عشريتين فقط.'

  const reference = form.reference.trim()
  if (reference.length < 3) {
    // المرجع هو ما يُطابَق به القيد بورقة البنك، وهو ما يمنع تسجيل التحويل
    // نفسه مرّتين. تركُه اختيارياً يُفرغ الدفتر من معناه.
    errors.reference = 'أدخل رقم مرجع التحويل (٣ أحرف على الأقل).'
  } else if (reference.length > 128) {
    errors.reference = 'رقم المرجع أطول من المسموح.'
  }

  const transferredAt = form.transferredAt.trim()
  const transferDate = transferredAt ? new Date(transferredAt) : null
  if (!transferDate || Number.isNaN(transferDate.getTime())) {
    errors.transferredAt = 'أدخل تاريخ التحويل.'
  } else if (transferDate.getTime() > Date.now()) {
    errors.transferredAt = 'تاريخ التحويل لا يكون في المستقبل.'
  }

  const note = form.note.trim()
  if (note.length > 512) {
    errors.note = 'الملاحظة أطول من المسموح.'
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }

  return {
    ok: true,
    value: {
      studentId: form.studentId.trim(),
      courseId: form.courseId.trim(),
      amount,
      reference,
      transferredAt,
      note: note.length > 0 ? note : undefined,
    },
  }
}
