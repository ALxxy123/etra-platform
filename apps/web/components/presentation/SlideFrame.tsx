import type { ReactNode } from 'react'
import { EtraLogo } from './EtraLogo'
import { formatSlideNumber } from '../../presentation/core/navigation'

type SlideFrameProps = {
  number: number
  title: string
  tone?: 'light' | 'dark'
  className?: string
  children: ReactNode
}

export function SlideFrame({
  number,
  title,
  tone = 'light',
  className = '',
  children,
}: SlideFrameProps) {
  return (
    <article
      className={`etra-slide etra-slide--${tone} ${className}`}
      aria-label={`${formatSlideNumber(number)} — ${title}`}
    >
      <div className="etra-slide__glow" aria-hidden="true" />
      <div className="etra-slide__contours" aria-hidden="true" />
      <header className="etra-slide__chrome">
        <EtraLogo tone={tone} />
        <span className="etra-slide__number" aria-hidden="true">
          {formatSlideNumber(number)}
        </span>
      </header>
      <div className="etra-slide__content">{children}</div>
    </article>
  )
}
