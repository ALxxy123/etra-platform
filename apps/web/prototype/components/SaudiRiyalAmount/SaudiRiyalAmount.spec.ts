import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const component = readFileSync(
  new URL('./SaudiRiyalAmount.tsx', import.meta.url),
  'utf8',
)

it('uses the local official asset and preserves text for assistive technology', () => {
  expect(component).toContain("'/saudi-riyal-symbol.svg'")
  expect(component).toContain('formatArCurrencyText(amount, fractionDigits)')
  expect(component).toContain('className="visually-hidden"')
  expect(component).toContain('aria-hidden="true"')
})

it('renders a number, official mark, and free state through explicit branches', () => {
  expect(component).toContain('if (amount === 0)')
  expect(component).toContain('formatArNumber(amount')
  expect(component).toContain('saudi-riyal-amount__symbol')
  expect(component).toContain('maskImage: `url(${SAUDI_RIYAL_SYMBOL_URL})`')
})
