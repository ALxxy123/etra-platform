/** بيانات سفير تجريبية مشتركة بين اختبارات واجهة السفير. */
import { bootcampFixture } from './fixtures'

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

export const PROGRAM = {
  open: true,
  minPayout: 100,
  refundWindowDays: 3,
  tiers: [
    { minSales: 5, amount: 75 },
    { minSales: 10, amount: 150 },
    { minSales: 20, amount: 300 },
    { minSales: 30, amount: 450 },
  ],
}

export const AMBASSADOR_DASHBOARD = {
  code: 'ETRA7F3A21',
  isActive: true,
  tiers: PROGRAM.tiers,
  minPayout: 100,
  refundWindowDays: 3,
  currentPeriod: {
    period: '2026-10',
    qualifiedSales: 7,
    tierAmount: 75,
    nextTier: { minSales: 10, amount: 150, remaining: 3 },
    settlesAt: '2026-11-03T21:00:00.000Z',
  },
  pendingPeriod: {
    period: '2026-09',
    qualifiedSales: 12,
    tierAmount: 150,
    settlesAt: '2026-10-03T21:00:00.000Z',
  },
  totals: { activeSales: 31, voidedSales: 1, legacyReferrals: 0 },
  balance: { earned: 525, paid: 300, inFlight: 0, available: 225 },
  bank: { accountName: 'سارة المطيري', bankName: 'الراجحي', iban: 'SA03 •••• 7519', complete: true },
}

const PERIOD_COUNTS: Array<[string, number]> = [
  ['2026-10', 7], ['2026-09', 12], ['2026-08', 6], ['2026-07', 4], ['2026-06', 2],
]

export const SALES = PERIOD_COUNTS.flatMap(([period, count], p) =>
  Array.from({ length: count }, (_, i) => ({
    id: `${period}-${i}`,
    period,
    paidAt: daysAgo(p * 30 + i + 1),
    status: p === 1 && i === 0 ? 'VOIDED' : 'ACTIVE',
    courseTitle: i % 2 ? 'معسكر تحليل البيانات' : 'معسكر تطوير الويب',
    buyer: ['سارة م.', 'خالد ع.', 'نورة ق.', 'فهد س.'][i % 4],
  })),
)

export const EARNINGS = [
  { id: 'e8', period: '2026-08', qualifiedSales: 6, amount: '75.00' },
  { id: 'e7', period: '2026-07', qualifiedSales: 4, amount: '0.00' },
]

export const PAYOUTS = [
  { id: 'p1', amount: '300.00', status: 'PAID', reference: 'TRX-2026-0912', note: null, iban: 'SA03 •••• 7519', createdAt: daysAgo(25), paidAt: daysAgo(23) },
]

export function ambassadorResponse(path: string, method = 'GET'): unknown {
  if (path === '/ambassador-program') return PROGRAM
  if (path === '/ambassadors/me')
    return { isAmbassador: true, suspended: false, code: AMBASSADOR_DASHBOARD.code, programOpen: true, application: null }
  if (path === '/ambassadors/dashboard') return AMBASSADOR_DASHBOARD
  if (path === '/ambassadors/sales') return SALES
  if (path === '/ambassadors/monthly-earnings') return EARNINGS
  if (path === '/ambassadors/earnings') return PAYOUTS
  if (path === '/courses/bootcamps') return [bootcampFixture()]
  if (method === 'PUT' && path === '/ambassadors/bank-details') return { saved: true }
  if (method === 'POST' && path === '/ambassadors/payouts') return { id: 'p2' }
  return undefined
}
