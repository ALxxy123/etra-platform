/**
 * ETRA identity tokens — taken from the platform, not invented:
 *  - violet / violetSoft / paper / ink: apps/web (`--etra-public-violet` #5234b7, `--etra-public-violet-soft` #9e59cd,
 *    `--etra-public-paper` #f6f3ed, `--etra-public-ink` #111016)
 *  - logo gradient #472EB4 → #A65DCE: apps/web/public/ETRA-logo.pdf (vector), exported to public/brand/etra-logo.svg
 *  - fonts: `--font-ui: 'Thmanyah Sans'`, `--font-code: 'JetBrains Mono'`
 */
export const color = {
  violet: '#5234B7',
  violetSoft: '#9E59CD',
  lavender: '#C59BEF',
  lavenderPale: '#EDE6F8',
  logoTop: '#472EB4',
  logoBottom: '#A65DCE',
  paper: '#F6F3ED',
  paperBright: '#FFFEFB',
  ink: '#111016',
  night: '#0B0912',
  nightRaised: '#16131F',
  line: 'rgba(197,155,239,0.22)',
  muted: '#8E8A99',
  mutedOnPaper: '#625D68',
  white: '#FFFFFF',
  // used once, for the broken link: a desaturated coral, not a neon red
  fault: '#E0707A',
  ok: '#5FD3A0',
} as const

export const font = {
  ui: "'Thmanyah Sans', system-ui, sans-serif",
  code: "'JetBrains Mono', ui-monospace, monospace",
} as const

export const radius = { card: 22, pill: 999, button: 14 } as const

/** cubic-bezier(.22,1,.36,1) — the ETRA house curve used across the product UI */
export const BRAND_BEZIER = [0.22, 1, 0.36, 1] as const
