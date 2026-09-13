/**
 * حالة المعسكر وقابليته للشراء والاسترداد — دالة نقيّة تُحسب من الوقت.
 *
 * لا تُخزَّن الحالة في القاعدة: حالة مخزَّنة تحتاج مهمة مجدولة تحدّثها، وتصير
 * كاذبة في اللحظة التي تتعطّل فيها تلك المهمة — فيُعرض معسكر «قادم» وقد
 * انتهى أمس. الاشتقاق من الوقت لا يخطئ ولا يحتاج صيانة.
 *
 * ونقيّة بلا Prisma ولا Nest ليُختبر كل فرع منها بلا قاعدة بيانات.
 */

export type BootcampState =
  /** لم يُجدول بعد — الأدمن أنشأه ولم يحدّد التواريخ */
  | 'UNSCHEDULED'
  /**
   * معسكر مسجّل بلا تواريخ — محتواه جاهز ويبدأه المشتري فوراً.
   *
   * حالة مستقلّة عن `UNSCHEDULED` رغم تطابق الحقول (`startsAt = null`):
   * الأولى تقول «ينتظر موعداً» والثانية «لا موعد له أصلاً». دمجهما يعني عرض
   * «التواريخ قريباً» على معسكر لا تواريخ له — انتظارٌ لا ينتهي أبداً.
   */
  | 'AVAILABLE'
  /** لم يبدأ */
  | 'UPCOMING'
  /** بين البداية والنهاية */
  | 'RUNNING'
  /** انتهى — يبقى قابلاً للبيع، والمشتري يحصل على التسجيلات */
  | 'ENDED';

export type BootcampDeliveryMode = 'LIVE' | 'RECORDED';

export interface BootcampTiming {
  startsAt: Date | null;
  endsAt: Date | null;
  enrollmentClosesAt: Date | null;
  seats: number | null;
  /** يغيب في الاستدعاءات القديمة — يُقرأ `LIVE` وهو ما كان عليه كل معسكر. */
  deliveryMode?: BootcampDeliveryMode | null;
  /**
   * شارة عرض «قريباً» وحدها — **لا تُغلق التسجيل**. قرار المستخدم
   * (2026-09-13): المعسكر المعلَن قريباً يُسجَّل فيه مبكراً. ويبقى الحقل هنا
   * ليُمرَّر مع التوقيت دون أن يمسّ الحساب؛ الإقفال الفعلي بالمقاعد أو
   * بـ`enrollmentClosesAt`.
   */
  comingSoon?: boolean | null;
}

export interface BootcampAvailability {
  state: BootcampState;
  /** هل يمكن الشراء الآن؟ */
  enrollmentOpen: boolean;
  /** سبب الإغلاق — يُعرض للزائر بدل زرّ صامت لا يعمل */
  closedReason: 'SOLD_OUT' | 'ENROLLMENT_CLOSED' | null;
  /** `null` = مقاعد بلا حدّ */
  seatsLeft: number | null;
  /**
   * الاسترداد قبل بدء المعسكر فقط: المقعد حُجز وحُرم منه غيره، والجلسة
   * المباشرة لا تُستعاد بعد حضورها.
   */
  refundable: boolean;
}

export function evaluateBootcamp(
  timing: BootcampTiming,
  seatsTaken: number,
  now: Date = new Date(),
): BootcampAvailability {
  const state = resolveState(timing, now);

  const seatsLeft =
    timing.seats === null ? null : Math.max(0, timing.seats - seatsTaken);
  const soldOut = seatsLeft !== null && seatsLeft === 0;
  const closedByDate =
    timing.enrollmentClosesAt !== null && now >= timing.enrollmentClosesAt;

  // «قريباً» ليست سبب إغلاق: شارة تُعرض والتسجيل المبكر مفتوح.
  // «اكتملت المقاعد» قبل «أُغلق التسجيل» حين يصدق الاثنان — الأولى تخبر
  // الزائر أن غيره سبقه، والثانية توحي بخطأ توقيت.
  const closedReason = soldOut
    ? ('SOLD_OUT' as const)
    : closedByDate
      ? ('ENROLLMENT_CLOSED' as const)
      : null;

  return {
    state,
    enrollmentOpen: closedReason === null,
    closedReason,
    seatsLeft,
    // معسكر بلا تاريخ بدء لم يبدأ بعد، فالاسترداد متاح.
    refundable: timing.startsAt === null || now < timing.startsAt,
  };
}

function resolveState(timing: BootcampTiming, now: Date): BootcampState {
  // المسجّل بلا تواريخ متاح لا «غير مجدول». وبتواريخ يُعامل كالمباشر: أدمن
  // حدّد نافذة زمنية لمعسكر مسجّل قصد شيئاً بها، فلا نتجاهلها.
  if (!timing.startsAt) {
    return timing.deliveryMode === 'RECORDED' ? 'AVAILABLE' : 'UNSCHEDULED';
  }
  if (now < timing.startsAt) return 'UPCOMING';
  // بلا تاريخ نهاية يبقى «جارياً» — ادّعاء انتهائه بلا دليل أسوأ من إبقائه.
  if (timing.endsAt && now > timing.endsAt) return 'ENDED';
  return 'RUNNING';
}

/**
 * هل هذه الجلسة مباشرة الآن؟ تُستعمل لشارة «مباشر الآن» ولفتح رابط الدخول.
 *
 * الرابط يُفتح قبل الموعد بمهلة: طالب يصل في الدقيقة الأولى ويجد الزرّ
 * مقفلاً يظنّ أنه فاته الموعد.
 */
export const JOIN_WINDOW_BEFORE_MS = 15 * 60 * 1000;

export function isSessionJoinable(
  session: { startAt: Date; endAt: Date },
  now: Date = new Date(),
): boolean {
  return (
    now.getTime() >= session.startAt.getTime() - JOIN_WINDOW_BEFORE_MS &&
    now <= session.endAt
  );
}

export function isSessionLive(
  session: { startAt: Date; endAt: Date },
  now: Date = new Date(),
): boolean {
  return now >= session.startAt && now <= session.endAt;
}

/**
 * رابط جلسة المعسكر يُكشف للطالب داخل نافذة الدخول فقط.
 *
 * كان الرابط يصل في الرد من لحظة نشر الجدول، و«القفل» في الواجهة وحدها — فمن
 * فتح أدوات المتصفّح أخذ روابط الأسابيع كلها ووزّعها. الآن الخادم لا يرسله قبل
 * موعده، و`hasMeetingLink` يخبر الواجهة أن رابطاً ينتظر فتعيد الجلب عند النافذة.
 *
 * الجلسة غير المرتبطة بمعسكر (حجز فردي) لا تُمسّ: موعدها اتفاقٌ بين طرفين.
 */
export function redactCourseMeetingUrl<
  T extends {
    courseId?: string | null;
    startAt: Date;
    endAt: Date;
    meetingUrl: string | null;
  },
>(session: T, now: Date = new Date()): T & { hasMeetingLink: boolean } {
  const hasMeetingLink = Boolean(session.meetingUrl);
  if (!session.courseId || isSessionJoinable(session, now)) {
    return { ...session, hasMeetingLink };
  }
  return { ...session, meetingUrl: null, hasMeetingLink };
}
