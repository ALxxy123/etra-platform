import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * سياسة صور المعسكرات — **بعد انقلابها**.
 *
 * كان هذا الملف يمنع الواجهة العامة من قراءة `course.thumbnailUrl` صراحةً
 * («لا صور بشر»)، فترسم صورة مخزونة تُختار بمطابقة كلمات في العنوان. وكانت
 * السياسة صحيحة يوم لم يكن للمعسكرات أغلفة مصمَّمة.
 *
 * ثم صار الأدمن يرفع بوستر المعسكر ويحفظه بنجاح — فتُلغيه الواجهة بصمت.
 * والأسوأ أن `seo.service.ts` كان يضع الغلاف المرفوع في `og:image`: فتُشارَك
 * الصفحة في واتساب فتظهر الصورة الصحيحة، وتُفتح فتظهر صورة أخرى.
 *
 * القاعدة الآن معكوسة: **الغلاف المرفوع هو مصدر الحقيقة**، والصورة المنسَّقة
 * احتياط لا يُعرض إلا حين لا غلاف. والمنطق كلّه في `lib/bootcampMedia.ts`
 * وحده حتى لا يتفرّع مرّة أخرى.
 */

const screenFile = resolve(import.meta.dirname, 'bootcampScreens.tsx')
const mediaFile = resolve(import.meta.dirname, '../lib/bootcampMedia.ts')
const cardFile = resolve(
  import.meta.dirname,
  '../components/CampCard/CampCard.tsx',
)
const publicDir = resolve(import.meta.dirname, '../../public')
const approvedMedia = [
  '/editorial/etra-code-fallback.webp',
  '/editorial/etra-data-fallback.webp',
  '/editorial/etra-product-fallback.webp',
  '/editorial/etra-mobile-fallback.webp',
  '/editorial/etra-security-fallback.webp',
  '/editorial/etra-interface-fallback.webp',
] as const

describe('bootcamp cover policy', () => {
  it('prefers the uploaded cover over curated art', () => {
    const source = readFileSync(mediaFile, 'utf8')
    // جسم `bootcampCover` وحده: تعريف `curatedFor` يسبقه في الملف، وترتيب
    // التعريفات ليس ترتيب القراءة.
    const body = source.slice(source.indexOf('export function bootcampCover'))
    const uploaded = body.indexOf('bootcamp.course.thumbnailUrl')
    const fallback = body.indexOf('curatedFor(')

    expect(uploaded).toBeGreaterThan(-1)
    expect(fallback).toBeGreaterThan(-1)
    // الغلاف المرفوع يُفحص ويُعاد قبل أن يُبنى الاحتياط أصلاً.
    expect(uploaded).toBeLessThan(fallback)
    // مسافات وحدها ليست صورة — حقل نصّي فارغ في القاعدة يُعامَل غياباً.
    expect(source).toContain('?.trim()')
  })

  it('routes every public bootcamp image through the single source of truth', () => {
    for (const file of [screenFile, cardFile]) {
      const source = readFileSync(file, 'utf8')
      expect(source).toContain('bootcampCover(')
      // لا مطابقة كلمات موازية: مسار واحد للصورة لا مساران يفترقان.
      expect(source).not.toContain('StillLife')
    }
  })

  it('references only approved local still-life assets that exist', () => {
    const source = readFileSync(mediaFile, 'utf8')
    const referencedMedia = Array.from(
      source.matchAll(/['"](\/editorial\/etra-[^'"]+\.webp)['"]/g),
      (match) => match[1],
    )

    expect(new Set(referencedMedia)).toEqual(new Set(approvedMedia))
    for (const mediaPath of approvedMedia) {
      expect(existsSync(resolve(publicDir, mediaPath.slice(1)))).toBe(true)
    }
  })

  it('keeps the enrollment decision before the long-form content', () => {
    const source = readFileSync(screenFile, 'utf8')
    const hero = source.indexOf('<section className="bp-hero"')
    const decision = source.indexOf('<aside className="bootcamp-detail__side bp-card">')
    const content = source.indexOf('<div className="bp-main">')

    expect(hero).toBeGreaterThan(-1)
    // البطاقة تلي الترويسة وتسبق المحتوى الطويل: على الجوال تُقرأ قبله،
    // وعلى الواسع تصعد فوق حافة الترويسة وتلتصق.
    expect(decision).toBeGreaterThan(hero)
    expect(decision).toBeLessThan(content)
  })

  it('caps the cover so the price stays near the top of the card', () => {
    /*
     * الغلاف رأس بطاقة الشراء. ارتفاعه مقيَّد حتى يبقى السعر وزرّ التسجيل
     * قريبين من أعلى الشاشة مهما كانت نسبة البوستر المرفوع.
     */
    const css = readFileSync(
      resolve(import.meta.dirname, 'bootcamp-product.css'),
      'utf8',
    )
    const start = css.indexOf('.bp-card__media .bootcamp-detail__cover {')
    const block = css.slice(start, css.indexOf('}', start))

    expect(start).toBeGreaterThan(-1)
    expect(block).toContain('max-height: 320px')
  })

  it('drains colour from curated art only, never from an uploaded cover', () => {
    const css = readFileSync(
      resolve(import.meta.dirname, 'bootcamps.css'),
      'utf8',
    )
    const source = readFileSync(screenFile, 'utf8')

    /*
     * الغسل اللوني كان على كل غلاف، فبوستر الأدمن المصمَّم يصل الزائر باهتاً
     * مطفأً — تشويه صامت لعمل لم يطلب أحد تشويهه.
     */
    expect(css).toContain('.bootcamp-detail__cover--curated')
    const base = css.slice(
      css.indexOf('.bootcamp-detail__cover {'),
      css.indexOf('.bootcamp-detail__cover--curated'),
    )
    expect(base).not.toContain('filter:')
    expect(source).toContain('cover.isUploaded')
  })

  it('reserves the image box so loading a cover never shifts the layout', () => {
    const css = readFileSync(
      resolve(import.meta.dirname, '../components/CampCard/CampCard.css'),
      'utf8',
    )
    // بلا نسبة محجوزة تقفز البطاقات عند وصول الصور (CLS) وتتفاوت أطوالها.
    expect(css).toContain('aspect-ratio: 16 / 9')
    expect(css).toContain('object-fit: cover')
  })
})
