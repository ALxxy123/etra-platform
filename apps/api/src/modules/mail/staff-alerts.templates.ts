import type { MailMessage } from './mail.service';
import {
  button,
  escapeHtml,
  layout,
  note,
  riyadhDateTime,
  row,
  siteLink,
} from './mail.templates';

/**
 * قوالب **تنبيهات الفريق**: رسائل تصل الإدارة والمرشد لحظة انضمام مشترك جديد.
 *
 * تختلف عن قوالب رحلة المتعلّم في ثلاثة أمور، وكلّها مقصود:
 *
 * 1. **المستلم موظّف لا عميل.** فلا ترحيب ولا تحفيز — عنوانٌ يقول ما حدث،
 *    وجدول حقائق يُقرأ في خمس ثوانٍ، وزرٌّ واحد إلى الشاشة التي يُتَّخذ فيها
 *    القرار.
 * 2. **لا رابط إيقاف.** هذه رسالة تشغيلية لا تسويقية؛ إيقافها يكون بمتغيّر
 *    الخادم لا بنقرة في بريد، وإلا أوقف موظّفٌ تنبيهاً يحتاجه غيره.
 * 3. **ما يراه المرشد أقلّ ممّا يراه الأدمن.** المبلغ والكوبون وطريقة الدفع لا
 *    تدخل رسالة المرشد: نصيبه يُعرض في «أرباحي» محسوباً، وعرض سعر البيع له
 *    كشفٌ لا يحتاجه لعمله.
 *
 * وكل قيمة تُهرَّب قبل العرض — أسماء المشتركين مدخلات مستخدمين.
 */

export type StaffAudience = 'admin' | 'mentor';

/** كيف حصل المشترك على مقعده — يُذكر صراحةً فلا تُقرأ المنحة بيعاً. */
export type JoinMethod = 'PURCHASE' | 'FREE' | 'GRANT';

const JOIN_METHOD_LABEL: Record<JoinMethod, string> = {
  PURCHASE: 'شراء مدفوع',
  FREE: 'تسجيل مجاني',
  GRANT: 'مقعد ممنوح بقرار إداري',
};

type Fact = [label: string, value: string, ltr?: boolean];

interface StaffCopy {
  subject: string;
  title: string;
  intro: string;
  facts: Fact[];
  notice?: string;
  label: string;
  path: string;
}

/** أرقام عربية مشرقية كبقية نصوص الرسالة. */
function arabicNumber(value: number): string {
  return Math.round(value).toLocaleString('ar-SA');
}

/** يُسقط الحقائق الفارغة بدل عرض «—» يملأ الجدول بلا معلومة. */
function fact(label: string, value: string | null | undefined, ltr = false): Fact[] {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? [[label, trimmed, ltr]] : [];
}

function moneyLabel(amount: number, currency: string): string {
  return `${amount.toFixed(2)} ${currency}`;
}

/**
 * المقاعد المتبقية. `null` = بلا حدّ، والصفر حالةٌ يجب أن تُقال صراحةً: هي
 * إشارة «أغلق البيع» لا خانة فارغة.
 */
function seatsLabel(seatsLeft: number | null | undefined): string | null {
  if (seatsLeft === null || seatsLeft === undefined) return null;
  return seatsLeft === 0 ? 'لم يتبقَّ مقعد' : `${arabicNumber(seatsLeft)}`;
}

/**
 * الهيكل المشترك لكل تنبيه فريق: تحية باسم المستلم، سطر يقول ما حدث، جدول
 * حقائق، تنبيه اختياري، زرّ واحد. والنسخة النصية تحمل الشيء نفسه كاملاً.
 */
function staffAlertEmail(to: string, recipientName: string | null, copy: StaffCopy): MailMessage {
  const action = siteLink(undefined, copy.path);
  const greeting = recipientName?.trim() ? `أهلاً ${recipientName.trim()}،` : 'أهلاً،';

  const facts = copy.facts.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0;border-collapse:collapse">
         ${copy.facts.map(([label, value, ltr]) => row(label, value, ltr)).join('')}
       </table>`
    : '';

  return {
    to,
    subject: `${copy.subject} | إترا`.replace(/[\r\n]+/g, ' ').slice(0, 200),
    html: layout(
      copy.title,
      `<p style="margin:0 0 6px">${escapeHtml(greeting)}</p>
       <p style="margin:0;color:#6b7280">${escapeHtml(copy.intro)}</p>
       ${facts}
       ${copy.notice ? note(escapeHtml(copy.notice)) : ''}
       ${button(action, copy.label)}
       <p style="margin:0;font-size:12px;color:#6b7280">
         تنبيه تشغيلي يصل فريق إترا عند كل انضمام جديد.
       </p>`,
      copy.intro,
    ),
    text: [
      greeting,
      copy.intro,
      ...copy.facts.map(([label, value]) => `${label}: ${value}`),
      ...(copy.notice ? [copy.notice] : []),
      `${copy.label}: ${action}`,
    ].join('\n\n'),
  };
}

export interface NewEnrollmentAlert {
  to: string;
  audience: StaffAudience;
  recipientName: string | null;
  studentName: string;
  studentEmail: string;
  studentPhone?: string | null;
  courseTitle: string;
  isBootcamp: boolean;
  mentorName?: string | null;
  joinMethod: JoinMethod;
  amount?: number | null;
  currency?: string | null;
  couponCode?: string | null;
  /** `null` = مقاعد بلا حدّ */
  seatsLeft?: number | null;
  /** إجمالي المسجّلين النشطين بعد هذا الانضمام */
  enrolledCount?: number | null;
  startsAt?: Date | null;
  occurredAt: Date;
  /** مسار داخل المنصة يفتحه الزرّ — يُصفَّى عبر `siteLink` */
  actionPath: string;
}

/**
 * «مشترك جديد» — النسخة التي تصل الأدمن وتلك التي تصل المرشد من مصدر واحد.
 *
 * الفرق بينهما في الحقائق لا في الشكل: الأدمن يرى المال وطريقة الانضمام
 * والكوبون، والمرشد يرى من انضمّ ومتى يبدأ معسكره وكم بقي من مقعد.
 */
export function newEnrollmentStaffEmail(params: NewEnrollmentAlert): MailMessage {
  const forAdmin = params.audience === 'admin';
  const kindLabel = params.isBootcamp ? 'المعسكر' : 'الدورة';
  const subject = params.isBootcamp
    ? `مشترك جديد في «${params.courseTitle}»`
    : `مشترك جديد في دورة «${params.courseTitle}»`;

  const money =
    forAdmin &&
    params.joinMethod === 'PURCHASE' &&
    typeof params.amount === 'number' &&
    Number.isFinite(params.amount)
      ? moneyLabel(params.amount, params.currency?.trim() || 'SAR')
      : null;

  const facts: Fact[] = [
    ...fact('المشترك', params.studentName),
    ...fact('بريده', params.studentEmail, true),
    // الجوال للأدمن وحده: المرشد يتواصل من داخل المنصة، ورقمٌ في بريده نسخة
    // ثانية من بيانات المتعلّم خارج حدود ما يحتاجه.
    ...(forAdmin ? fact('جواله', params.studentPhone, true) : []),
    ...fact(kindLabel, params.courseTitle),
    ...(forAdmin ? fact('المرشد', params.mentorName) : []),
    ...(forAdmin ? fact('طريقة الانضمام', JOIN_METHOD_LABEL[params.joinMethod]) : []),
    ...(money ? fact('المبلغ', money, true) : []),
    ...(forAdmin ? fact('الكوبون', params.couponCode, true) : []),
    ...fact('المقاعد المتبقية', seatsLabel(params.seatsLeft)),
    ...(typeof params.enrolledCount === 'number'
      ? fact('إجمالي المسجّلين', arabicNumber(params.enrolledCount))
      : []),
    ...fact('موعد الانطلاق', startLabel(params.startsAt)),
    ...fact('وقت الانضمام', riyadhLabel(params.occurredAt)),
  ];

  return staffAlertEmail(params.to, params.recipientName, {
    subject,
    title: subject,
    intro: forAdmin
      ? `انضمّ مشترك جديد إلى ${kindLabel} «${params.courseTitle}».`
      : // الموصول يتبع جنس الكلمة: «المعسكر الذي ترشده» و«الدورة التي ترشدها».
        `انضمّ متعلّم جديد إلى ${kindLabel} «${params.courseTitle}» ${
          params.isBootcamp ? 'الذي ترشده' : 'التي ترشدها'
        }.`,
    facts,
    notice:
      params.seatsLeft === 0
        ? 'اكتملت مقاعد هذا المعسكر — أُغلق الشراء تلقائياً.'
        : !forAdmin && params.joinMethod === 'GRANT'
          ? 'هذا مقعد ممنوح بقرار إداري لا عملية شراء.'
          : undefined,
    label: forAdmin ? 'افتح لوحة المتابعة' : 'افتح ملف المتعلّم',
    path: params.actionPath,
  });
}

export interface NewSubscriptionAlert {
  to: string;
  recipientName: string | null;
  subscriberName: string;
  subscriberEmail: string;
  subscriberPhone?: string | null;
  planLabel: string;
  amount: number;
  currency: string;
  periodEnd?: Date | null;
  ambassadorCode?: string | null;
  occurredAt: Date;
  actionPath: string;
}

/** «اشتراك جديد في المنصة» — باقة لا معسكر، فلا مرشد لها ولا مقاعد. */
export function newSubscriptionStaffEmail(params: NewSubscriptionAlert): MailMessage {
  const subject = `اشتراك جديد في المنصة — ${params.planLabel}`;
  return staffAlertEmail(params.to, params.recipientName, {
    subject,
    title: subject,
    intro: `فعّل ${params.subscriberName} اشتراك ${params.planLabel} في إترا.`,
    facts: [
      ...fact('المشترك', params.subscriberName),
      ...fact('بريده', params.subscriberEmail, true),
      ...fact('جواله', params.subscriberPhone, true),
      ...fact('الباقة', params.planLabel),
      ...fact('المبلغ', moneyLabel(params.amount, params.currency || 'SAR'), true),
      ...fact('سارٍ حتى', riyadhLabel(params.periodEnd)),
      ...fact('رمز السفير', params.ambassadorCode, true),
      ...fact('وقت الاشتراك', riyadhLabel(params.occurredAt)),
    ],
    label: 'افتح سجلّ العمليات',
    path: params.actionPath,
  });
}

function riyadhLabel(value: Date | null | undefined): string | null {
  const formatted = riyadhDateTime(value ?? undefined);
  return formatted ? `${formatted} بتوقيت الرياض` : null;
}

/** معسكر بلا تاريخ بدء لا يُوصف بموعد — يُقال ذلك بدل تركه فارغاً. */
function startLabel(startsAt: Date | null | undefined): string | null {
  if (!startsAt) return null;
  return riyadhLabel(startsAt);
}
