import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function SlideTitle({
  eyebrow,
  children,
  inverted = false,
}: {
  eyebrow?: string
  children: ReactNode
  inverted?: boolean
}) {
  return (
    <div className={`etra-title-block ${inverted ? 'is-inverted' : ''}`}>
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

export function StorysetCredit() {
  return (
    <a
      className="etra-storyset-credit"
      href="https://storyset.com/"
      target="_blank"
      rel="noreferrer"
    >
      Illustration by Storyset
    </a>
  )
}
