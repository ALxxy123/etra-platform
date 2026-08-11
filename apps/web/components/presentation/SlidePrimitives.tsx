import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function SlideTitle({
  eyebrow,
  children,
}: {
  eyebrow?: string
  children: ReactNode
}) {
  return (
    <div className="etra-title-block">
      {eyebrow ? <p className="etra-eyebrow">{eyebrow}</p> : null}
      <h1>{children}</h1>
    </div>
  )
}
export function IconDisc({ icon: Icon, label }: { icon: LucideIcon; label?: string }) {
  return (
    <span className="etra-icon-disc" aria-label={label}>
      <Icon aria-hidden="true" />
    </span>
  )
}
