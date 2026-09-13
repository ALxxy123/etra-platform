import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * المنطق كلّه في `ImageUploader` الآن، و`ProductImageUploader` غلافٌ يثبّت
 * مواصفة `product`. فالفحص يقع على الأصل، ويبقى على الغلاف أن يمرّر
 * المواصفة الصحيحة — رافعٌ يرسل الغرض الخطأ يرفع غلاف المنتج تحت الأوسمة.
 */
const source = readFileSync(
  new URL('../ImageUploader/ImageUploader.tsx', import.meta.url),
  'utf8',
)
const wrapper = readFileSync(
  new URL('./ProductImageUploader.tsx', import.meta.url),
  'utf8',
)
const specs = readFileSync(
  new URL('../../lib/productImage.ts', import.meta.url),
  'utf8',
)

describe('ImageUploader', () => {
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
    expect(source).toContain('processImage')
    expect(source).toContain('uploadImage')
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

  /**
   * الوجه الآخر للعطل نفسه: «مشغول» يبقى عالقاً بعد إغلاق النموذج.
   *
   * الأدمن يختار غلافاً فيصل إلى القصّ ثم يُلغي، فيُزال الرافع والحالة `true`
   * — ويبقى زرّ حفظ المعسكر معطّلاً في كل فتحة تالية بلا صورة على الشاشة.
   */
  it('يرفع علم الانشغال عند إزالته لا يتركه عالقاً', () => {
    expect(source).toContain('busyChangeRef.current?.(false)')
  })

  it('says plainly that the picked image is not saved yet', () => {
    // معاينة بلا تحذير تُقرأ حفظاً — والصورة تضيع بصمت.
    expect(source).toContain('لم تُرفع الصورة بعد')
    expect(source).toContain('اعتماد ورفع')
  })

  it('يقصّ بنسبة المواصفة لا بـ16:9 ثابتة', () => {
    // كل قصّ يمرّ بـ`cropForSpec` مع المواصفة نفسها: نسيانها يقصّ الأيقونة
    // المربّعة عريضةً فتظهر ممطوطة، ويقصّ شعار الشريك الذي يجب أن يُحفظ كاملاً.
    expect(source).not.toMatch(/coverCrop\(/)
    const calls = source.match(/cropForSpec\(/g) ?? []
    expect(calls.length).toBeGreaterThan(0)
    expect(source.match(/cropForSpec\(\s*\{[^}]*\},\s*spec,/g)?.length).toBe(calls.length)
  })

  it('يوسم كل نسخة بمعرّف فريد — صفحة برافعين لا تكرّر المعرّف', () => {
    expect(source).toContain('useId()')
    expect(source).toContain('aria-labelledby={labelId}')
    expect(source).not.toContain('id="product-image-label"')
  })

  it('الغلاف يثبّت مواصفة المنتج', () => {
    expect(wrapper).toContain('spec="product"')
  })
})

describe('مواصفات الصور', () => {
  it('لكل غرض مواصفته: لا شكل واحد لكل الصور', () => {
    for (const key of ['product', 'blogCover', 'avatar', 'badgeIcon']) {
      expect(specs).toContain(`${key}:`)
    }
  })

  it('أيقونة الوسام وحدها تحفظ الشفافية — التسطيح يرسم مربّعاً حولها', () => {
    const badge = specs.slice(specs.indexOf('badgeIcon:'))
    expect(badge.slice(0, 400)).toContain('transparent: true')
  })

  it('صورة الحساب مربّعة بسقف يمنع رفع ملف الكاميرا كما هو', () => {
    const avatar = specs.slice(specs.indexOf('avatar:'), specs.indexOf('badgeIcon:'))
    expect(avatar).toContain('aspect: 1')
    expect(avatar).toContain('max: { width: 800, height: 800 }')
  })
})
