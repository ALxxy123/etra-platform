/**
 * مظهر مساحة الأدمن: فاتح، داكن (تصوّر «ليل إترا»)، أو يتبع النظام.
 *
 * التفضيل يُحفظ في هذا المتصفّح وحده، والقيمة الافتراضية «فاتح» فلا يتغيّر
 * شيء لمن لم يختر. الوضع الداكن يُفعَّل بسمة `data-admin-theme="dark"` على
 * `<html>` (لا على غلاف اللوحة) لتصل إلى النوافذ المنبثقة المرسومة خارجه.
 */
export type AdminThemePreference = 'light' | 'dark' | 'system'
export type AdminTheme = 'light' | 'dark'

export const ADMIN_THEME_STORAGE_KEY = 'etra.admin.theme'
export const ADMIN_THEME_ATTRIBUTE = 'data-admin-theme'
export const ADMIN_THEME_DEFAULT: AdminThemePreference = 'light'

export const ADMIN_THEME_OPTIONS: ReadonlyArray<{ value: AdminThemePreference; label: string }> = [
  { value: 'light', label: 'فاتح' },
  { value: 'dark', label: 'داكن' },
  { value: 'system', label: 'تلقائي' },
]

export function parseAdminThemePreference(value: unknown): AdminThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : ADMIN_THEME_DEFAULT
}

export function resolveAdminTheme(preference: AdminThemePreference, systemPrefersDark: boolean): AdminTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light'
  return preference
}

type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'setItem'>

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** التخزين قد يُرفض (نافذة خاصة، بيانات موقع محظورة): نعود للافتراضي بصمت. */
export function readAdminThemePreference(storage: ReadableStorage | null = browserStorage()): AdminThemePreference {
  try {
    return parseAdminThemePreference(storage?.getItem(ADMIN_THEME_STORAGE_KEY))
  } catch {
    return ADMIN_THEME_DEFAULT
  }
}

export function writeAdminThemePreference(
  preference: AdminThemePreference,
  storage: WritableStorage | null = browserStorage(),
): void {
  try {
    storage?.setItem(ADMIN_THEME_STORAGE_KEY, preference)
  } catch {
    // الاختيار يبقى ساري المفعول لهذه الجلسة وإن لم يُحفظ.
  }
}
