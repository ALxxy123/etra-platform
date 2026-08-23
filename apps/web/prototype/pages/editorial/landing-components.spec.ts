import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

function source(name: string) {
  return readFileSync(resolve(import.meta.dirname, name), 'utf8')
}

describe('editorial landing resource components', () => {
  it('offers stable loading, honest empty, and retryable error states', () => {
    const contents = source('BootcampResourceState.tsx')
    expect(contents).toContain('جارٍ تحميل المعسكرات')
    expect(contents).toContain(
      'لا توجد معسكرات معلنة الآن — سنعرض الدفعة القادمة هنا فور نشرها.',
    )
    expect(contents).toContain('إعادة المحاولة')
    expect(contents).toContain('onClick={onRetry}')
  })

  it('renders public bootcamp facts and a details link without mentor imagery', () => {
    const contents = source('BootcampProgramme.tsx')
    expect(contents).toContain('formatBootcampDate(course.startsAt)')
    expect(contents).toContain('formatCohortDuration(bootcamp)')
    expect(contents).toContain('bootcampBadge(bootcamp)')
    expect(contents).toContain('bootcampPrimaryAction(bootcamp)')
    expect(contents).toContain('to={`/bootcamps/${course.slug}`}')
    expect(contents).not.toContain('avatarUrl')
  })
})
