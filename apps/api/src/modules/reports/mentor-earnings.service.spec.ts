import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReportsService } from './reports.service'

afterEach(() => vi.useRealTimers())

describe('ReportsService.mentorEarnings', () => {
  it('derives the mentor share from paid owned-course transactions', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00.000Z'))
    const prisma = {
      payment: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'payment-1',
            amount: 500,
            paidAt: new Date('2026-08-10T12:00:00.000Z'),
            user: { fullName: 'سارة' },
            course: { title: 'هندسة الواجهات' },
          },
          {
            id: 'payment-2',
            amount: 250,
            paidAt: new Date('2026-07-10T12:00:00.000Z'),
            user: { fullName: 'محمد' },
            course: { title: 'واجهات API' },
          },
        ]),
      },
    }
    const settings = { get: vi.fn().mockResolvedValue(40) }
    const service = new ReportsService(prisma as never, settings as never)

    const result = await service.mentorEarnings('mentor-1')

    expect(result).toMatchObject({ monthAmount: 200, totalAmount: 300, sharePct: 40 })
    expect(result.rows).toEqual([
      expect.objectContaining({ id: 'payment-1', grossAmount: 500, shareAmount: 200 }),
      expect.objectContaining({ id: 'payment-2', grossAmount: 250, shareAmount: 100 }),
    ])
    expect(result.series).toHaveLength(6)
    expect(prisma.payment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PAID', type: 'ONE_TIME' }),
      }),
    )
  })
})
