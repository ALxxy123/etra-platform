import { describe, expect, it } from 'vitest'
import {
  ADMIN_THEME_DEFAULT,
  ADMIN_THEME_STORAGE_KEY,
  parseAdminThemePreference,
  readAdminThemePreference,
  resolveAdminTheme,
  writeAdminThemePreference,
} from './adminTheme'

describe('تفضيل مظهر مساحة الأدمن', () => {
  it('يبقى فاتحاً لمن لم يختر شيئاً', () => {
    expect(ADMIN_THEME_DEFAULT).toBe('light')
    expect(readAdminThemePreference({ getItem: () => null })).toBe('light')
  })

  it('يرفض القيم الغريبة ويعود للافتراضي', () => {
    expect(parseAdminThemePreference('dark')).toBe('dark')
    expect(parseAdminThemePreference('system')).toBe('system')
    expect(parseAdminThemePreference('DARK')).toBe('light')
    expect(parseAdminThemePreference(undefined)).toBe('light')
  })

  it('يتبع النظام في الوضع التلقائي فقط', () => {
    expect(resolveAdminTheme('system', true)).toBe('dark')
    expect(resolveAdminTheme('system', false)).toBe('light')
    expect(resolveAdminTheme('light', true)).toBe('light')
    expect(resolveAdminTheme('dark', false)).toBe('dark')
  })

  it('يحفظ الاختيار ويقرؤه بالمفتاح نفسه', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    }
    writeAdminThemePreference('dark', storage)
    expect(store.get(ADMIN_THEME_STORAGE_KEY)).toBe('dark')
    expect(readAdminThemePreference(storage)).toBe('dark')
  })

  it('لا ينكسر حين يرفض المتصفّح التخزين', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    expect(readAdminThemePreference(blocked)).toBe('light')
    expect(() => writeAdminThemePreference('dark', blocked)).not.toThrow()
  })
})
