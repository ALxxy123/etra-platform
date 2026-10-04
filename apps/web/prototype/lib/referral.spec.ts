import { beforeEach, describe, expect, it } from 'vitest'
import {
  captureReferral,
  normalizeReferralCode,
  readReferral,
  referralLink,
  REFERRAL_DAYS,
} from './referral'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as Storage
})

describe('رابط السفير', () => {
  it('يلتقط الرمز من الرابط ويوحّد حالة الأحرف', () => {
    expect(captureReferral('?ref=etra1a2b3c', 1000)).toBe('ETRA1A2B3C')
    expect(readReferral(2000)).toBe('ETRA1A2B3C')
  })

  it('آخر رابط هو المعتمد، والرمز غير الصالح لا يمسح السابق', () => {
    captureReferral('?ref=ETRAAAAAAA', 1)
    captureReferral('?ref=<script>', 2)
    expect(readReferral(3)).toBe('ETRAAAAAAA')
    captureReferral('?ref=ETRABBBBBB', 4)
    expect(readReferral(5)).toBe('ETRABBBBBB')
  })

  it('ينتهي بعد ٣٠ يوماً', () => {
    captureReferral('?ref=ETRA123456', 0)
    expect(readReferral(REFERRAL_DAYS * 86_400_000)).toBe('ETRA123456')
    expect(readReferral(REFERRAL_DAYS * 86_400_000 + 1)).toBeNull()
  })

  it('يبني رابط المشاركة بلا تكرار المعامل', () => {
    expect(referralLink('https://etra.sa', 'ETRA123456')).toBe('https://etra.sa/?ref=ETRA123456')
    expect(referralLink('https://etra.sa', 'ETRA123456', '/bootcamps/web')).toBe(
      'https://etra.sa/bootcamps/web?ref=ETRA123456',
    )
    expect(normalizeReferralCode(' x ')).toBeNull()
  })
})
