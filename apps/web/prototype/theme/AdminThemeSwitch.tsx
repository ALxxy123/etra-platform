import { useId } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { ADMIN_THEME_OPTIONS, type AdminThemePreference } from './adminTheme'

const ICONS: Record<AdminThemePreference, typeof Sun> = { light: Sun, dark: Moon, system: Monitor }

/**
 * مبدّل المظهر في شريط مساحة الأدمن. أزرار راديو حقيقية: الأسهم تتنقّل بينها
 * وقارئ الشاشة يعلن الخيار المختار دون أي سلوك مكتوب يدوياً.
 */
export function AdminThemeSwitch({
  value,
  onChange,
}: {
  value: AdminThemePreference
  onChange: (next: AdminThemePreference) => void
}) {
  const name = useId()
  return (
    <fieldset className="admin-theme-switch">
      <legend className="visually-hidden">مظهر لوحة الإدارة</legend>
      {ADMIN_THEME_OPTIONS.map((option) => {
        const Icon = ICONS[option.value]
        return (
          <label key={option.value} className="admin-theme-switch__option">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <Icon size={15} strokeWidth={2} aria-hidden />
            <span>{option.label}</span>
          </label>
        )
      })}
    </fieldset>
  )
}
