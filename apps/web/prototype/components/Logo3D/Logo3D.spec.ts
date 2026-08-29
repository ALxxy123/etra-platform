import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MARK,
  REFLECTION_GEOMETRY,
  adjustMark,
  depthBandFill,
  depthBandOf,
} from './Logo3D'

/** سطوع تقريبي (0–255) للمقارنة بين ألوان النطاقات. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const root = resolve(import.meta.dirname, '../../../../..')

/** صناديق الحروف الأربعة، مرتّبة يساراً⇐يميناً: E · T · R · A. */
function letterBoxes(d: string) {
  const boxes = d
    .split('M')
    .filter(Boolean)
    .map((subpath) => {
      const points = subpath
        .replace(/Z$/, '')
        .split('L')
        .map((pair) => pair.split(' ').map(Number))
      const xs = points.map(([x = 0]) => x)
      const ys = points.map(([, y = 0]) => y)
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
    })
    .sort((a, b) => a.x0 - b.x0)

  // تُضمّ المسارات الفرعية المتجاورة أفقياً في حرف واحد (شريط E العلوي منفصل مثلاً)
  const letters: typeof boxes = []
  for (const box of boxes) {
    const current = letters.at(-1)
    if (current && box.x0 <= current.x1 + 20) {
      current.x1 = Math.max(current.x1, box.x1)
      current.y0 = Math.min(current.y0, box.y0)
      current.y1 = Math.max(current.y1, box.y1)
    } else {
      letters.push({ ...box })
    }
  }
  const [E, T, R, A] = letters
  return { E: E!, T: T!, R: R!, A: A!, count: letters.length }
}

describe('هندسة الشعار المجسَّم', () => {
  const raw = letterBoxes(MARK)
  const out = letterBoxes(adjustMark(MARK))

  it('يبقى الشعار أربعة حروف بثمانية مسارات فرعية', () => {
    expect(out.count).toBe(4)
    expect(adjustMark(MARK).split('M').filter(Boolean)).toHaveLength(8)
  })

  /** الطلب: E في البداية هو المرتفع، لا A. */
  it('يرفع حرف E كاملاً ١٢ وحدة', () => {
    expect(out.E.y0).toBeCloseTo(raw.E.y0 - 12, 2)
    // «كاملاً» تعني القاع يرتفع معه — انكسار السطر مقصود لا سهو
    expect(out.E.y1).toBeCloseTo(raw.E.y1 - 12, 2)
  })

  it('يجعل E أعلى قمّةً من بقيّة الحروف بوضوح', () => {
    expect(out.T.y0 - out.E.y0).toBeGreaterThan(11)
    expect(out.R.y0 - out.E.y0).toBeGreaterThan(11)
    expect(out.A.y0 - out.E.y0).toBeGreaterThan(11)
  })

  /**
   * قمّة A كانت تتجاوز البقيّة 2.5 وحدة (≈ بكسل واحد معروضاً). تُخفَض لتستوي
   * تماماً مع T وR — وهذا ما طُلب حرفياً.
   */
  it('يسوّي قمّة A مع T وR', () => {
    expect(raw.A.y0).toBeLessThan(raw.T.y0) // الحال قبل التعديل
    expect(Math.abs(out.A.y0 - out.T.y0)).toBeLessThan(0.2)
    expect(Math.abs(out.A.y0 - out.R.y0)).toBeLessThan(0.2)
  })

  /** يُخفَض رأس المثلّث وحده؛ إزاحة A كلّه كانت ستُنزل قاعه تحت السطر. */
  it('لا يُزيح حرف A ككلّ', () => {
    expect(out.A.y1).toBeCloseTo(raw.A.y1, 2)
    expect(out.A.x0).toBeCloseTo(raw.A.x0, 2)
  })

  it('لا يمسّ T وR إطلاقاً', () => {
    for (const key of ['x0', 'x1', 'y0', 'y1'] as const) {
      expect(out.T[key]).toBeCloseTo(raw.T[key], 2)
      expect(out.R[key]).toBeCloseTo(raw.R[key], 2)
    }
  })

  /** الإطار يبدأ من y=0، فقمّة E المرفوعة يجب أن تبقى داخله. */
  it('يبقى الشعار داخل الإطار بعد الرفع', () => {
    expect(out.E.y0).toBeGreaterThan(0)
  })
})

describe('خامة العمق', () => {
  /**
   * كانت الطبقات الثلاثون بالتعبئة نفسها فيُقرأ الجانب لوحاً مسطَّحاً. الحارس
   * على أن العمق **ينحدر نحو الظلّ** كلّما بَعُد، لا على قيم ألوان بعينها.
   */
  it('يغمق كلّما بَعُد النطاق', () => {
    const near = depthBandFill(0)
    const far = depthBandFill(9)
    expect(luminance(far.top)).toBeLessThan(luminance(near.top))
    expect(luminance(far.bottom)).toBeLessThan(luminance(near.bottom))
  })

  it('ينحدر انحداراً مطّرداً بلا قفزات عكسية', () => {
    const tops = Array.from({ length: 10 }, (_, band) => luminance(depthBandFill(band).top))
    for (let i = 1; i < tops.length; i++) {
      expect(tops[i]!).toBeLessThan(tops[i - 1]!)
    }
  })

  /** الجانب يجب أن يبقى أغمق من الوجه عند كل ارتفاع، وإلّا انهار الإحساس بالسُّمك. */
  it('يبقى أغمق من الوجه في أعلى الحرف وأسفله', () => {
    const nearest = depthBandFill(0)
    expect(luminance(nearest.top)).toBeLessThan(luminance('#4932b0'))
    expect(luminance(nearest.bottom)).toBeLessThan(luminance('#a060c5'))
  })

  it('يوزّع كل الطبقات على النطاقات بلا خروج عن المدى', () => {
    const bands = Array.from({ length: 30 }, (_, i) => depthBandOf(i))
    expect(Math.min(...bands)).toBe(0)
    expect(Math.max(...bands)).toBe(9)
    // الطبقة ٠ أبعد الطبقات (تُرسم أوّلاً) فتقع في أغمق نطاق
    expect(bands[0]).toBe(9)
    expect(bands.at(-1)).toBe(0)
  })
})

describe('الانعكاس الأرضي', () => {
  const { objectBottom, mirrorY, reflectionTop, viewHeight } = REFLECTION_GEOMETRY

  /**
   * عطبٌ وقعتُ فيه: حُسب خطّ المرآة من ارتفاع صندوق الشعار (268)
   * لا من قاع الحبر، وعُكس الوجه وحده دون العمق — فبدأ الانعكاس أسفل الإطار
   * بنحو ٨ وحدات ولم يظهر منه شيء. ولم يكن ليسقط أيّ اختبار.
   */
  it('يقع الانعكاس داخل الإطار فيُرى فعلاً', () => {
    expect(reflectionTop).toBeLessThan(viewHeight)
    // ويبقى له مدى معتبر لا سطرٌ رفيع
    expect(viewHeight - reflectionTop).toBeGreaterThan(30)
  })

  it('يلامس خطّ المرآة قاعَ المجسَّم لا صندوقه', () => {
    expect(mirrorY - objectBottom).toBeGreaterThan(0)
    expect(mirrorY - objectBottom).toBeLessThan(8)
  })

  /** الفجوة بين الحروف وانعكاسها يجب أن تبقى ضيّقة، وإلّا بدا الانعكاس منفصلاً. */
  it('لا يفصل الانعكاس عن الحروف فجوة', () => {
    expect(reflectionTop - objectBottom).toBeLessThan(10)
  })
})

describe('تصيير الشعار المجسَّم', () => {
  const source = readFileSync(
    resolve(root, 'apps/web/prototype/components/Logo3D/Logo3D.tsx'),
    'utf8',
  )

  /**
   * أوّل بناء كرّر المسار في كل طبقة عمق: ٣٠ نسخة ⇒ وسم 123KB، أثقل من الصورة
   * التي استُبدل بها أصلاً. الحارس على أن الطبقات مراجع `use` لا مسارات.
   */
  it('يبني طبقات العمق بـuse لا بتكرار المسار', () => {
    // ينتهي عند `return (` الخاصّ بالمكوّن (بمسافتين)، لا عند الذي داخل الحلقة
    const depthBlock = source.slice(
      source.indexOf('const depth = Array.from'),
      source.indexOf('\n  return ('),
    )
    expect(depthBlock).toContain('DEPTH_LAYERS')
    expect(depthBlock).toContain('<use')
    expect(depthBlock).not.toContain('<path')
  })

  /**
   * التدرّجات يُشار إليها بـ`url(#id)`. ولو كان المعرّف ثابتاً وصُيّر المكوّن
   * مرّتين في صفحة واحدة، سرقت إحدى النسختين تعريف الأخرى وظهر الشعار بلا
   * ألوان — عطب لا يظهر إلا عند الاستعمال الثاني.
   */
  it('يولّد معرّفات التعريفات بـuseId', () => {
    expect(source).toContain('useId()')
    expect(source).not.toMatch(/\bid="/)
  })

  /**
   * الطفو واللمعة والإمالة زينة بحتة، فتتوقّف **الثلاثة** عند طلب تقليل
   * الحركة. والحارس يفحص كلاً منها على حدة: فحصٌ عامّ لوجود `animation: none`
   * كان سيمرّ ولو بقيت اللمعة تدور.
   */
  it('يوقف الطفو واللمعة والإمالة عند تقليل الحركة', () => {
    const css = readFileSync(
      resolve(root, 'apps/web/prototype/components/Logo3D/Logo3D.css'),
      'utf8',
    )
    const query = css.slice(css.indexOf('prefers-reduced-motion'))
    for (const selector of ['__svg', '__sweep', '__stage']) {
      expect(query).toContain(selector)
    }
    expect(query).toContain('animation: none')
    expect(query).toContain('transition: none')
  })

  /**
   * الإمالة تحتاج حارساً في JS أيضاً: الـCSS يلغي الانتقال لكنه لا يمنع كتابة
   * المتغيّرات، فيبقى المجسَّم يقفز مع كل حركة فأرة رغم طلب السكون.
   */
  it('يحرس الإمالة في JS لا بالـCSS وحده', () => {
    expect(source).toContain("matchMedia('(prefers-reduced-motion: reduce)')")
    expect(source).toContain('tiltAllowed')
    const handler = source.slice(source.indexOf('const handleMove'), source.indexOf('const handleLeave'))
    expect(handler).toContain('if (!tiltAllowed.current')
  })
})
