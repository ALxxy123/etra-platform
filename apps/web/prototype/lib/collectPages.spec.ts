import { describe, expect, it, vi } from 'vitest'
import {
  collectAllPages,
  ExportTooLargeError,
  type PagedBody,
} from './collectPages'

type Row = { id: string }

/** خادم وهمي يخدم `total` صفاً بحجم صفحة معلوم. */
function server(total: number, pageSize: number) {
  const all: Row[] = Array.from({ length: total }, (_, index) => ({
    id: `row-${index}`,
  }))
  const totalPages = Math.ceil(total / pageSize)
  const fetchPage = vi.fn(
    async (page: number): Promise<PagedBody<Row>> => ({
      rows: all.slice((page - 1) * pageSize, page * pageSize),
      total,
      page,
      pageSize,
      totalPages,
    }),
  )
  return { all, fetchPage, totalPages }
}

describe('collectAllPages', () => {
  /** الحالة التي طلبها المستخدم صراحةً. */
  it('٥٣ صفاً بحجم ٢٠ ⇒ ٣ نداءات و٥٣ صفاً بلا تكرار ولا سقوط', async () => {
    const { all, fetchPage } = server(53, 20)

    const rows = await collectAllPages<Row>({ fetchPage })

    expect(fetchPage).toHaveBeenCalledTimes(3)
    expect(fetchPage.mock.calls.map((call) => call[0])).toEqual([1, 2, 3])
    expect(rows).toHaveLength(53)
    expect(new Set(rows.map((row) => row.id)).size).toBe(53)
    expect(rows).toEqual(all)
  })

  it('يجلب صفحة واحدة حين يكفي', async () => {
    const { fetchPage } = server(5, 20)

    const rows = await collectAllPages<Row>({ fetchPage })

    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(rows).toHaveLength(5)
  })

  it('يعمل مع سجلّ فارغ بلا نداءات زائدة', async () => {
    const { fetchPage } = server(0, 20)

    const rows = await collectAllPages<Row>({ fetchPage })

    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(rows).toEqual([])
  })

  it('يُبلّغ التقدّم بعد كل صفحة', async () => {
    const { fetchPage } = server(53, 20)
    const progress: Array<[number, number]> = []

    await collectAllPages<Row>({
      fetchPage,
      onProgress: (loaded, total) => progress.push([loaded, total]),
    })

    expect(progress).toEqual([
      [20, 53],
      [40, 53],
      [53, 53],
    ])
  })

  /**
   * فشل الصفحة الثانية: لا ملف جزئي. الدالّة ترمي، فلا يصل المُنادي إلى
   * `downloadCsv` أصلاً — وهذا هو الضمان، لا رسالةٌ تُعرض بعد تنزيل ناقص.
   */
  it('يرمي عند فشل صفحة في المنتصف ولا يُعيد نتيجة جزئية', async () => {
    const { fetchPage } = server(53, 20)
    fetchPage.mockImplementationOnce(async (page) => ({
      rows: [{ id: 'row-0' }],
      total: 53,
      page,
      pageSize: 20,
      totalPages: 3,
    }))
    fetchPage.mockImplementationOnce(async () => {
      throw new Error('انقطع الاتصال')
    })

    await expect(collectAllPages<Row>({ fetchPage })).rejects.toThrow(
      'انقطع الاتصال',
    )
    // لم تُطلب الصفحة الثالثة بعد الفشل.
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  /** السقف يرمي ولا يقتطع — الاقتطاع الصامت هو العطل نفسه. */
  it('يرمي حين يتجاوز السجلّ سقف الصفحات بدل أن يقتطع', async () => {
    const { fetchPage } = server(20_000, 20)

    await expect(
      collectAllPages<Row>({ fetchPage, pageCap: 50 }),
    ).rejects.toBeInstanceOf(ExportTooLargeError)

    // توقّف عند الصفحة الأولى — لم يُغرق الخادم بألف نداء قبل أن يستسلم.
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })

  it('يقبل سجلاً على حافة السقف تماماً', async () => {
    const { fetchPage } = server(1000, 20)

    const rows = await collectAllPages<Row>({ fetchPage, pageCap: 50 })

    expect(rows).toHaveLength(1000)
    expect(fetchPage).toHaveBeenCalledTimes(50)
  })

  /** خادم يُعيد `totalPages: 0` لسجلّ فارغ لا يجوز أن يُدخلنا حلقة. */
  it('لا يدور على totalPages صفراً', async () => {
    const fetchPage = vi.fn(async (page: number) => ({
      rows: [],
      total: 0,
      page,
      pageSize: 20,
      totalPages: 0,
    }))

    const rows = await collectAllPages<Row>({ fetchPage })

    expect(rows).toEqual([])
    expect(fetchPage).toHaveBeenCalledTimes(1)
  })
})
