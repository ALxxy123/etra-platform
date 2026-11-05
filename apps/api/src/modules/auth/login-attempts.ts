/**
 * حدّ محاولات الدخول **لكل حساب** — فوق حدّ العنوان (`@Throttle` على `login`).
 *
 * حدّ العنوان وحده لا يوقف تخمين كلمة مرور حسابٍ بعينه من عناوين كثيرة: عشر
 * محاولات في الدقيقة من كل عنوان، ومئة عنوان، تعني ألف تخمين في الدقيقة على
 * الحساب نفسه. هنا يُعدّ الفشل على البريد نفسه أيّاً كان مصدره.
 *
 * - يُعدّ الفشل لبريدٍ لا حساب له أيضاً: وإلا كشف الفرقُ أيّ البُرُد مسجّلة.
 * - القفل يخصّ الدخول بكلمة المرور وحده: قوقل و«نسيت كلمة المرور» يعملان،
 *   فلا يستطيع مهاجمٌ أن يحبس صاحب الحساب خارجه — أقصى ما يفعله تأخيره.
 * - النجاح يمسح العدّاد.
 *
 * الذاكرة محلية كحدّ العنوان نفسه (`ThrottlerModule` بلا مخزن مشترك): الخادم
 * واحد اليوم، وتعدّد الخوادم يحتاج مخزناً مشتركاً للاثنين معاً.
 */
export const LOGIN_FAILURE_LIMIT = 10;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60_000;
export const LOGIN_LOCK_MS = 15 * 60_000;
/** سقف الذاكرة: سيلٌ من بُرُد عشوائية لا يُنمّي الخريطة بلا حدّ. */
export const LOGIN_TRACKED_LIMIT = 50_000;

type Entry = { failures: number; windowStartedAt: number; lockedUntil: number };

export class LoginAttempts {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly now: () => number = Date.now) {}

  private key(email: string): string {
    return email.trim().toLowerCase();
  }

  /** الدقائق المتبقية من القفل، أو `0` إن كان الدخول مسموحاً. */
  lockedMinutes(email: string): number {
    const entry = this.entries.get(this.key(email));
    const remaining = entry ? entry.lockedUntil - this.now() : 0;
    return remaining > 0 ? Math.ceil(remaining / 60_000) : 0;
  }

  recordFailure(email: string): void {
    const key = this.key(email);
    const at = this.now();
    let entry = this.entries.get(key);
    if (!entry || at - entry.windowStartedAt > LOGIN_FAILURE_WINDOW_MS) {
      entry = { failures: 0, windowStartedAt: at, lockedUntil: 0 };
    }
    entry.failures += 1;
    if (entry.failures >= LOGIN_FAILURE_LIMIT) {
      entry.lockedUntil = at + LOGIN_LOCK_MS;
      // نافذة جديدة بعد القفل: لا يتراكم الفشل القديم على ما بعده.
      entry.failures = 0;
      entry.windowStartedAt = at;
    }
    // حذفٌ ثم إضافة يجعل الترتيب ترتيب آخر استخدام — الأقدم يُطرد أولاً.
    this.entries.delete(key);
    this.entries.set(key, entry);
    this.evict();
  }

  recordSuccess(email: string): void {
    this.entries.delete(this.key(email));
  }

  /**
   * يطرد الأقدم استخداماً حين تتجاوز الخريطة سقفها. طردُ قفلٍ بهذا يتطلب
   * أكثر من خمسين ألف بريد مختلف، وحدّ العنوان يجعله غير عملي.
   */
  private evict(): void {
    for (const key of this.entries.keys()) {
      if (this.entries.size <= LOGIN_TRACKED_LIMIT) break;
      this.entries.delete(key);
    }
  }
}
