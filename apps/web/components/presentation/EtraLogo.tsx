type EtraLogoProps = {
  tone?: 'light' | 'dark'
}

export function EtraLogo({ tone = 'light' }: EtraLogoProps) {
  return (
    <span
      className={`etra-logo etra-logo--${tone}`}
      role="img"
      aria-label="ETRA"
    />
  )
}
