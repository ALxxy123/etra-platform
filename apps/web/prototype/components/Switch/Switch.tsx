import { useId, type InputHTMLAttributes, type ReactNode } from 'react'
import './Switch.css'

/**
 * مفتاح تشغيل/إيقاف.
 *
 * ## لماذا مربّع اختيار حقيقي مخفيّ بصرياً
 *
 * البديل الشائع — `<div role="switch" onClick>` — يبدو صحيحاً ويسقط في أول
 * اختبار حقيقي: لا يصله التركيز بلوحة المفاتيح، ولا تشغّله المسافة، ولا يدخل
 * في نموذج. فالعنصر هنا `<input type="checkbox">` بكل سلوكه الأصلي، مغطّى
 * بمسار مرسوم، و`role="switch"` يخبر قارئ الشاشة أنه مفتاحٌ لا مربّع اختيار.
 *
 * ## التسمية
 *
 * `label` يلفّ المدخل فالنقر على النصّ يبدّله. وحين تكون التسمية في مكان آخر
 * من الصفحة (عنوان بطاقة مثلاً) يُمرَّر `labelledBy` بمعرّفه بدل `label`.
 * أحدهما مطلوب — مفتاحٌ بلا اسم لا يُقرأ.
 *
 * أصل هذا المكوّن CSS محلّي في صفحة تفضيلات البريد؛ رُفع هنا حين احتاجته
 * لوحة إعدادات المنصة، فبقي مصدراً واحداً بدل نسختين تفترقان.
 */

type SwitchProps = {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  /** نصّ مرئي بجوار المفتاح. يُستغنى عنه بـ`labelledBy` حين تكون التسمية خارجه. */
  label?: ReactNode
  /** معرّف العنصر الذي يسمّي المفتاح — حين لا يحمل المفتاح نصّه بنفسه. */
  labelledBy?: string
  /** نصّ الحالة على يسار المسار: «مفعّل»/«موقوف» أو «جارٍ الحفظ…». */
  stateText?: ReactNode
  className?: string
} & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'checked' | 'onChange' | 'type' | 'role' | 'className'
>

export function Switch({
  checked,
  onCheckedChange,
  label,
  labelledBy,
  stateText,
  className = '',
  id,
  ...inputProps
}: SwitchProps) {
  const generatedId = useId()
  const labelId = `${id ?? generatedId}-label`
  return (
    <label className={`etra-switch ${className}`.trim()}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        aria-labelledby={labelledBy ?? (label ? labelId : undefined)}
        onChange={(event) => onCheckedChange(event.target.checked)}
        {...inputProps}
      />
      <span className="etra-switch__track" aria-hidden />
      {label ? (
        <span id={labelId} className="etra-switch__label">
          {label}
        </span>
      ) : null}
      {stateText ? (
        <span className="etra-switch__state">{stateText}</span>
      ) : null}
    </label>
  )
}
