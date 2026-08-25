import Image from 'next/image'
import { getDay01Illustration } from '../../presentation/day01/illustrations'

type SlideIllustrationProps = {
  slide: number
  className?: string
  decorative?: boolean
  priority?: boolean
}

export function SlideIllustration({
  slide,
  className = '',
  decorative = false,
  priority = false,
}: SlideIllustrationProps) {
  const { src, alt, motion, placement } = getDay01Illustration(slide)

  return (
    <figure
      className={`etra-illustration etra-illustration--${motion} etra-illustration--${placement} ${className}`}
    >
      <Image
        src={src}
        alt={decorative ? '' : alt}
        fill
        priority={priority}
        sizes="(max-width: 900px) 44vw, 720px"
      />
    </figure>
  )
}
