import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import './InputField.css'

type FieldProps = {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  className?: string
}

export function InputField({
  label,
  hint,
  error,
  className = '',
  id,
  ...inputProps
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const messageId = `${inputId}-message`
  const showLabel = label !== undefined && label !== null && String(label).trim() !== ''
  return (
    <div className={`etra-field ${className}`.trim()}>
      {showLabel ? (
        <label className="etra-field__label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <input
        id={inputId}
        className={`etra-input ${error ? 'etra-input--error' : ''}`.trim()}
        {...inputProps}
        aria-invalid={error ? true : inputProps['aria-invalid']}
        aria-describedby={[inputProps['aria-describedby'], (error || hint) ? messageId : null].filter(Boolean).join(' ') || undefined}
      />
      {error ? <span id={messageId} className="etra-field__error" role="alert">{error}</span> : null}
      {hint && !error ? <span id={messageId} className="etra-field__hint">{hint}</span> : null}
    </div>
  )
}

export function TextAreaField({
  label,
  hint,
  error,
  className = '',
  id,
  ...props
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const messageId = `${inputId}-message`
  const showLabel = label !== undefined && label !== null && String(label).trim() !== ''
  return (
    <div className={`etra-field ${className}`.trim()}>
      {showLabel ? (
        <label className="etra-field__label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <textarea
        id={inputId}
        className={`etra-textarea ${error ? 'etra-textarea--error' : ''}`.trim()}
        {...props}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={[props['aria-describedby'], (error || hint) ? messageId : null].filter(Boolean).join(' ') || undefined}
      />
      {error ? <span id={messageId} className="etra-field__error" role="alert">{error}</span> : null}
      {hint && !error ? <span id={messageId} className="etra-field__hint">{hint}</span> : null}
    </div>
  )
}

export function SelectField({
  label,
  hint,
  error,
  className = '',
  id,
  children,
  ...props
}: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const messageId = `${inputId}-message`
  const showLabel = label !== undefined && label !== null && label !== ''
  return (
    <div className={`etra-field ${className}`.trim()}>
      {showLabel ? (
        <label className="etra-field__label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <select id={inputId} className={`etra-select ${error ? 'etra-input--error' : ''}`.trim()} {...props}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={[props['aria-describedby'], (error || hint) ? messageId : null].filter(Boolean).join(' ') || undefined}>
        {children}
      </select>
      {error ? <span id={messageId} className="etra-field__error" role="alert">{error}</span> : null}
      {hint && !error ? <span id={messageId} className="etra-field__hint">{hint}</span> : null}
    </div>
  )
}
