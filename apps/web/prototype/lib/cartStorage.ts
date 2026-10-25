import { type PrototypeCourse } from "../fixtures/common";

export type EtraCartItem = {
  id: string;
  title: string;
  /** المجال من التصنيفات — غائب حتى يسنده الأدمن، فلا تُعرض شارته. */
  domain?: string;
  priceSar: number;
  gradient?: "a" | "b" | "c" | "d";
};

const STORAGE_KEY = "etra-cart";
export const ETRA_CART_CHANGED = "etra-cart-changed";
export const ETRA_AUTH_CHANGED = "etra-auth-changed";

const AUTH_KEY = "etra-auth";
const ROLE_KEY = "etra-role";
const ACCESS_TOKEN_KEY = "etra-access-token";
const USER_KEY = "etra-user";

export type EtraUserRole =
  "student" | "mentor" | "ambassador" | "admin" | "finance";

export function readEtraRole(): EtraUserRole {
  if (typeof window === "undefined") return "student";
  const r = localStorage.getItem(ROLE_KEY);
  if (r === "mentor" || r === "ambassador" || r === "admin" || r === "finance")
    return r;
  return "student";
}

export function setEtraRole(role: EtraUserRole) {
  localStorage.setItem(ROLE_KEY, role);
}

export function isEtraSessionAuthed(): boolean {
  if (typeof window === "undefined") return false;
  return sessionStorage.getItem(AUTH_KEY) === "1";
}

/**
 * هل دخل أحدٌ من هذا المتصفّح ولم يخرج؟ الدور يُحفظ في `localStorage` عند كل
 * دخول ويُمسح عند الخروج، فهو قرينة كعكة تحديث قد تكون حيّة — بلاها لا معنى
 * لنداء `/auth/refresh` من زائر لم يدخل قط (٤٠١ مضمون في كل تحميل).
 */
export function hadEtraSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(ROLE_KEY) !== null;
  } catch {
    return false;
  }
}

export function startEtraSession(role: EtraUserRole) {
  sessionStorage.setItem(AUTH_KEY, "1");
  setEtraRole(role);
  notifyAuthChanged();
}

export function saveBackendSession(params: {
  accessToken: string;
  user: { id: string; email: string; fullName: string; role: string };
}) {
  sessionStorage.setItem(AUTH_KEY, "1");
  sessionStorage.setItem(ACCESS_TOKEN_KEY, params.accessToken);
  sessionStorage.setItem(USER_KEY, JSON.stringify(params.user));
  setEtraRole(roleFromBackend(params.user.role));
  notifyAuthChanged();
}

export function restoreEtraSession() {
  if (typeof window === "undefined") return;
  if (sessionStorage.getItem(AUTH_KEY) === "1") {
    notifyAuthChanged();
  }
}

export function readBackendAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

export type BackendSessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: string;
  /**
   * صورة الحساب.
   *
   * محفوظة في الجلسة ليظهر تغييرها فوراً في كل ما يرسم `Avatar` — بلا
   * ذلك يرفع المستخدم صورته ويبقى الحرف الأول في رأس الصفحة حتى يعيد
   * تسجيل الدخول. اختيارية: جلسة قديمة محفوظة قبل هذا الحقل تبقى صالحة.
   */
  avatarUrl?: string | null;
};

export function readBackendUser(): BackendSessionUser | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    const user = JSON.parse(raw) as Partial<BackendSessionUser>;
    if (!user.id || !user.email || !user.fullName || !user.role) return null;
    return user as BackendSessionUser;
  } catch {
    return null;
  }
}

/** يحدّث بيانات المستخدم المخزَّنة بعد حفظ الملف الشخصي وينبّه الواجهة. */
export function updateBackendUser(
  patch: Partial<Omit<BackendSessionUser, "id">>,
) {
  const current = readBackendUser();
  if (!current) return;
  const next: BackendSessionUser = { ...current, ...patch };
  sessionStorage.setItem(USER_KEY, JSON.stringify(next));
  notifyAuthChanged();
}

export function roleFromBackend(role: string): EtraUserRole {
  if (role === "MENTOR") return "mentor";
  if (role === "AMBASSADOR") return "ambassador";
  if (role === "FINANCE") return "finance";
  if (role === "ADMIN") return "admin";
  return "student";
}

/** مسار «الملف الشخصي» حسب الدور (لوحات التجربة). */
export function profilePathForRole(role: EtraUserRole): string {
  if (role === "finance") return "/finance";
  if (role === "admin") return "/admin";
  if (role === "mentor") return "/mentor/profile";
  if (role === "ambassador") return "/ambassador/profile";
  return "/student/profile";
}

/** الصفحة الأولى بعد تسجيل الدخول حسب الدور. */
export function dashboardPathForRole(role: EtraUserRole): string {
  if (role === "finance") return "/finance";
  if (role === "admin") return "/admin";
  if (role === "mentor") return "/mentor";
  if (role === "ambassador") return "/ambassador";
  return "/student";
}

export function logoutEtraSession(
  options: { preserveLabDrafts?: boolean } = {},
) {
  const owner = readBackendUser()?.id;
  if (owner && !options.preserveLabDrafts) {
    const prefix = `etra-lab-draft:${encodeURIComponent(owner)}:`;
    for (const key of Object.keys(sessionStorage))
      if (
        key.startsWith(prefix) ||
        key === `etra-lab-playground:${encodeURIComponent(owner)}`
      )
        sessionStorage.removeItem(key);
  }
  sessionStorage.removeItem(AUTH_KEY);
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  localStorage.removeItem(AUTH_KEY);
  localStorage.removeItem(ROLE_KEY);
  notifyAuthChanged();
}

export function notifyAuthChanged() {
  window.dispatchEvent(new CustomEvent(ETRA_AUTH_CHANGED));
}

function emitCartChanged() {
  window.dispatchEvent(new CustomEvent(ETRA_CART_CHANGED));
}

export function readCart(): EtraCartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is EtraCartItem =>
        Boolean(x) &&
        typeof x === "object" &&
        typeof (x as EtraCartItem).id === "string" &&
        typeof (x as EtraCartItem).title === "string" &&
        typeof (x as EtraCartItem).priceSar === "number",
    );
  } catch {
    return [];
  }
}

export function writeCart(items: EtraCartItem[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  emitCartChanged();
}

/**
 * بطاقة المتجر → عنصر سلة.
 *
 * تأخذ البطاقة نفسها لا معرّفها: النسخة السابقة كانت تبحث في
 * `sampleCourses` — لقطة الإقلاع ذات الـ٢٤ منتجاً — وتعيد `null` لما لم
 * يكن فيها. فالمنتج القادم من صفحة ثانية أو من نتيجة بحث خادمي يُضغط
 * «أضف للسلة» فلا يحدث شيء ولا تظهر رسالة. الآن يستحيل ذلك بنيوياً.
 */
export function productToCartItem(course: PrototypeCourse): EtraCartItem {
  return {
    id: course.id,
    title: course.title,
    domain: course.domain,
    priceSar: course.priceSar,
    gradient: course.gradient,
  };
}

/*
 * حُذفت `courseToCartItem`: كانت تبني عنصر السلّة بالبحث عن المعرّف في لقطة
 * الإقلاع — فما لم يقع ضمن أوّل ٢٤ منتجاً لا يدخل السلّة أبداً. ولم يبقَ لها
 * مستهلك بعد أن صار الشراء كلّه من صفحة المعسكر وبيدها كائن المنتج كاملاً.
 */

export function addCourseToCart(course: EtraCartItem) {
  const cur = readCart();
  if (cur.some((i) => i.id === course.id)) return;
  writeCart([...cur, course]);
}

export function removeFromCart(id: string) {
  writeCart(readCart().filter((i) => i.id !== id));
}

/** عدد عناصر السلة عند تسجيل الدخول فقط (للشارة في الشريط). */
export function authedCartCount(): number {
  if (typeof window === "undefined") return 0;
  if (!isEtraSessionAuthed()) return 0;
  return readCart().length;
}

export function subscribeCart(onChange: () => void): () => void {
  const handler = () => onChange();
  window.addEventListener(ETRA_CART_CHANGED, handler);
  window.addEventListener(ETRA_AUTH_CHANGED, handler);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === AUTH_KEY || e.key === ROLE_KEY)
      onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(ETRA_CART_CHANGED, handler);
    window.removeEventListener(ETRA_AUTH_CHANGED, handler);
    window.removeEventListener("storage", onStorage);
  };
}
