import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import {
  ADMIN_THEME_ATTRIBUTE,
  readAdminThemePreference,
  resolveAdminTheme,
  writeAdminThemePreference,
  type AdminTheme,
  type AdminThemePreference,
} from './adminTheme'

const DARK_QUERY = '(prefers-color-scheme: dark)'

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(DARK_QUERY).matches
    : false
}

/**
 * يقرأ تفضيل المظهر ويطبّقه على `<html>` ما دامت مساحة الأدمن معروضة.
 * عند مغادرتها (أو حين `enabled` خاطئ لغير الأدمن) تُزال السمة فيعود الموقع
 * العام فاتحاً كما هو.
 */
export function useAdminTheme(enabled: boolean) {
  const [preference, setPreferenceState] = useState<AdminThemePreference>(() => readAdminThemePreference())
  const [systemDark, setSystemDark] = useState(systemPrefersDark)

  useEffect(() => {
    if (!enabled || preference !== 'system' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(DARK_QUERY)
    const onChange = () => setSystemDark(query.matches)
    onChange()
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [enabled, preference])

  const theme: AdminTheme = resolveAdminTheme(preference, systemDark)

  // قبل الرسم: لا يرى الأدمن الصفحة فاتحة لحظةً ثم تنقلب.
  useLayoutEffect(() => {
    const root = document.documentElement
    if (!enabled) return
    root.setAttribute(ADMIN_THEME_ATTRIBUTE, theme)
    root.style.colorScheme = theme
    return () => {
      root.removeAttribute(ADMIN_THEME_ATTRIBUTE)
      root.style.removeProperty('color-scheme')
    }
  }, [enabled, theme])

  const setPreference = useCallback((next: AdminThemePreference) => {
    setPreferenceState(next)
    writeAdminThemePreference(next)
  }, [])

  return { preference, theme, setPreference }
}
