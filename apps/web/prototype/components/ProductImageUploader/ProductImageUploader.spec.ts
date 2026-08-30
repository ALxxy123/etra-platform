import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./ProductImageUploader.tsx', import.meta.url),
  'utf8',
)

describe('ProductImageUploader', () => {
  it('supports drag, crop, progress, retry, replace and removal accessibly', () => {
    for (const token of [
      'onDrop',
      'aria-label="تكبير الصورة"',
      'role="progressbar"',
      'إعادة المحاولة',
      'استبدال الصورة',
      'إزالة الصورة',
    ]) {
      expect(source).toContain(token)
    }
    expect(source).toContain('PRODUCT_IMAGE_ACCEPT')
    expect(source).toContain('processProductImage')
    expect(source).toContain('uploadProductImage')
  })

  /**
   * العطل الذي أضاع أغلفة المعسكرات فعلاً.
   *
   * الرافع يعرض الصورة المختارة في معاينة القصّ قبل رفعها، فيظنّها الأدمن
   * محفوظة ويضغط «حفظ» في النموذج — و`thumbnailUrl` ما زال فارغاً. فيراها
   * في لوحته ولا يراها زائر واحد، وهو ما حدث في الإنتاج.
   */
  it('blocks the form save while a crop is still unapproved', () => {
    // `crop` ضمن حالات الانشغال: بدونها يُفتح زرّ الحفظ على قيمة قديمة.
    expect(source).toContain('state.kind === "crop"')
    const busy = source.slice(source.indexOf('const busy ='))
    expect(busy.slice(0, 160)).toContain('"crop"')
  })

  it('says plainly that the picked image is not saved yet', () => {
    // معاينة بلا تحذير تُقرأ حفظاً — والصورة تضيع بصمت.
    expect(source).toContain('لم تُرفع الصورة بعد')
    expect(source).toContain('اعتماد ورفع')
  })
})
