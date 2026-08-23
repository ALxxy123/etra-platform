type LogoProps = {
  variant?: 'gradient' | 'white'
  height?: number
  className?: string
}

export function Logo({ variant = 'gradient', height = 32, className = '' }: LogoProps) {
  const src = variant === 'white' ? '/logo-ETRA-alt.png' : '/logo-email.png'
  return (
    <img
      src={src}
      alt="ETRA"
      className={className}
      width={Math.round(height * 3.4)}
      height={height}
      decoding="async"
      style={{ width: 'auto', height }}
    />
  )
}
