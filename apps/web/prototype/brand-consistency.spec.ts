import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BRAND, CONTACT } from '@etra/constants'
import { describe, expect, it } from 'vitest'

/**
 * حارس هوية إترا.
 *
 * وحدة `packages/constants/src/brand.ts` وحدها لا تمنع أحداً من كتابة تعريف
 * جديد لإترا داخل ملف واجهة — وهذا بالضبط ما أنتج **تسعة** تعريفات متضاربة.
 * هذا الملف هو النصف الآخر من الإصلاح.
 *
 * سابقته في المستودع: `pages/editorial/landing-content.spec.ts` يمنع بالطريقة
 * نفسها ادّعاءات الثقة الكاذبة.
 */

const APPS = resolve(import.meta.dirname, '../../../apps')
const SKIP_DIRS = new Set(['node_modules', 'dist', 'out', '.next', '.turbo', 'coverage'])

/** كل ملفات المصدر في التطبيقين — الحارس يجب أن يرى عبر حدّ web/api. */
function sourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) sourceFiles(join(dir, entry.name), acc)
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('brand-consistency.spec.ts')) {
      acc.push(join(dir, entry.name))
    }
  }
  return acc
}

const FILES = sourceFiles(APPS)

/** الملفات التي تحمل نصوصاً تسويقية عامة — أشدّ ما يجب أن يكون صادقاً. */
const PUBLIC_MARKETING = [
  resolve(import.meta.dirname, 'pages/publicScreens.tsx'),
  resolve(import.meta.dirname, 'pages/editorial/LandingPage.tsx'),
  resolve(import.meta.dirname, 'pages/storePublicPages.tsx'),
  resolve(import.meta.dirname, 'pages/bootcampScreens.tsx'),
  resolve(import.meta.dirname, 'layouts/public/PublicFooter.tsx'),
  resolve(import.meta.dirname, 'layouts/public/PublicHeader.tsx'),
]

/**
 * النصّ بلا تعليقات. تعليقات هذا المستودع عربية وكثيرة، وهي التي **تشرح** لماذا
 * تقاعد تعريف أو لماذا مُنع ادّعاء — فلا يجوز أن يرسب الحارس على شرحه نفسه.
 * وهي القاعدة نفسها المعتمدة في عدّ الأسطر بـ`docs/COPY.md`.
 */
function codeOf(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ')
}

function findFilesContaining(needle: string, files: string[] = FILES): string[] {
  return files.filter((file) => codeOf(file).includes(needle))
}

describe('هوية إترا — مصدر واحد', () => {
  /**
   * كل واحدة من هذه كانت تعريفاً حيّاً لإترا في موضع مختلف. عودة أيٍّ منها
   * تعني عودة التشتّت.
   */
  it('لا يحيا أيّ تعريف متقاعد لإترا في الشيفرة', () => {
    const retired = [
      'منصة تمكين تقني',
      'إترا للتمكين التقني',
      'منصة إترا التعليمية — التمكين التقني',
      'منصة التعلّم والمسارات المهنية',
      'منصة تعليمية سعودية متكاملة',
      'ETRA — منصة',
    ]

    for (const phrase of retired) {
      expect(findFilesContaining(phrase), `تعريف متقاعد «${phrase}»`).toEqual([])
    }
  })

  /**
   * أهمّ تأكيدة في الملف. في الإنتاج يقدّم الـAPI تصدير الواجهة الثابت ويستبدل
   * وسوم الميتا، فالعنوان الذي يصل جوجل وواتساب هو نسخة `seo.service.ts`
   * وحدها. كتابة القيمة نصّاً في الملفين أنتج عنوانين مختلفين، وإصلاح أحدهما
   * دون الآخر **غير مرئي**. الحلّ الوحيد أن يستهلكا الثابت نفسه.
   */
  it('مصدرا عنوان الصفحة الرئيسية يستهلكان الثابت نفسه', () => {
    const shell = readFileSync(resolve(APPS, 'web/app/layout.tsx'), 'utf8')
    const server = readFileSync(resolve(APPS, 'api/src/modules/seo/seo.service.ts'), 'utf8')

    expect(shell).toContain('BRAND.titleHome')
    expect(server).toContain('BRAND.titleHome')
    expect(shell).toContain('BRAND.metaDescription')
    expect(server).toContain('BRAND.metaDescription')

    // ولا يكتب أيٌّ منهما القيمة نصّاً بجانب الثابت.
    expect(shell).not.toContain(`'${BRAND.titleHome}'`)
    expect(server).not.toContain(`'${BRAND.titleHome}'`)
  })

  /** JSON لا يستورد، فالاختبار هو الرابط الوحيد الممكن بينه وبين الوحدة. */
  it('الـmanifest يطابق وحدة الهوية', () => {
    const manifest = JSON.parse(
      readFileSync(resolve(APPS, 'web/public/manifest.webmanifest'), 'utf8'),
    ) as { name: string; short_name: string; description: string }

    expect(manifest.name).toBe(BRAND.legalName)
    expect(manifest.short_name).toBe(BRAND.nameAr)
    expect(manifest.description).toBe(BRAND.metaDescription)
  })
})

describe('صدق النصوص العامة', () => {
  /**
   * `recordReferral` لا يُستدعى إلا في فرع `SUBSCRIPTION` من `payments.service`،
   * وشراء الاشتراك مرفوض بـForbidden في `payments.controller`. أي وعد بعائد
   * للسفير غير قابل للتنفيذ اليوم، ويخالف قاعدة `PRODUCT.md`:
   * «Public claims, testimonials, ratings, and metrics must come from real sources.»
   */
  it('لا يَعِد أيّ نصّ عام بعمولة أو أرباح للسفير', () => {
    for (const claim of ['أرباح الشهر', '٠ تحويل']) {
      expect(findFilesContaining(claim, PUBLIC_MARKETING), `ادّعاء «${claim}»`).toEqual([])
    }
  })

  /**
   * نسبة العمولة ممنوعة في **كل** الشيفرة لا في الصفحات العامة وحدها: كانت
   * «٥٪» تعيش أيضاً عنواناً لعمود في جدول لوحة السفير. والباكند يدفع مبلغاً
   * ثابتاً لكل إحالة (`commissionPerSubscription`) يختلف بين حساب وآخر، فأي
   * نسبة مكتوبة رقمٌ لا يخصّ من يقرؤه.
   *
   * ومثلها حصّة المرشد: `finance.mentorSharePct` إعداد يعدّله الأدمن.
   */
  it('لا نسبة عمولة ولا حصّة مكتوبة في أي مكان', () => {
    for (const pct of ['عمولة ٥٪', 'عمولة ٥ ٪', 'الإيرادات ٤٠٪', 'عمولة 5%']) {
      expect(findFilesContaining(pct), `نسبة مثبّتة «${pct}»`).toEqual([])
    }
  })

  /** الاشتراكات موقوفة: المسارات تُحوَّل، والشراء مرفوض. */
  it('لا يَعِد أيّ نصّ عام بالاشتراكات', () => {
    expect(findFilesContaining('اشتراك', PUBLIC_MARKETING)).toEqual([])
  })
})

describe('مصدر واحد لبيانات التواصل', () => {
  it('لا يُكتب الهاتف ولا البريد نصّاً خارج وحدة الثوابت', () => {
    for (const literal of [CONTACT.phoneE164, CONTACT.phoneDisplay, CONTACT.email]) {
      expect(findFilesContaining(literal), `بيانات تواصل مكرّرة «${literal}»`).toEqual([])
    }
  })

  /** البريد انتقل إلى نطاق إترا؛ العنوان القديم لا يعود في أي سطح. */
  it('لا أثر لبريد النطاق القديم', () => {
    expect(findFilesContaining('etrahub@gmail.com')).toEqual([])
    expect(CONTACT.email.endsWith('@etra.sa')).toBe(true)
  })
})

describe('انضباط الكتابة', () => {
  /**
   * الشدّة: `docs/COPY.md` يعتمد الصور المشدّدة. كانت المنصة تخلط بين
   * «المتعلمين» و«المتعلّمين» و«التعلم» و«التعلّم» في الشاشة الواحدة.
   */
  it('يلتزم الصور المشدّدة المعتمدة', () => {
    const unshadda = ['المتعلمين', 'المتعلم ', 'التعلم', 'متعلمي', 'تقدمك', 'المسجلة']
    for (const word of unshadda) {
      expect(findFilesContaining(word), `صورة بلا شدّة «${word}»`).toEqual([])
    }
  })

  /**
   * أسماء المنصات الأجنبية بأبجديتها: كان حقل «رابط أعمالك» يقترح «لينكدإن أو
   * جيتهب»، والنقل الحرفي يجعل النصّ يبدو مترجَماً آلياً — عكس المقصود تماماً.
   *
   * يشمل الفحص التعليقات كذلك (فلا يمرّ عبر `codeOf`): الاسم الواحد يُكتب
   * بصورة واحدة في المستودع كلّه.
   *
   * `واتساب` ليست هنا: تعرّبت فعلاً واستقرّت في الاستعمال العربي.
   */
  it('لا يُنقَل اسم منصة أجنبية حرفياً إلى العربية', () => {
    const transliterated = ['جيتهب', 'قيتهب', 'لينكدإن', 'لينكد إن', 'جيت هب']
    for (const name of transliterated) {
      const hits = FILES.filter((file) => readFileSync(file, 'utf8').includes(name))
      expect(hits, `اسم منقول حرفياً «${name}»`).toEqual([])
    }
  })

  /**
   * اسم المنصة لا يُستعمل حشواً مكان بيانات يجهلها الباكند: كان يُعرض مدرّباً
   * لكل دورة، واسمَ دورة لكل واجب.
   */
  it('لا يُملأ حقل مجهول باسم المنصة', () => {
    for (const fabrication of ["mentor: 'منصة إترا'", "course: 'منصة إترا'"]) {
      expect(findFilesContaining(fabrication), `تلفيق عرض «${fabrication}»`).toEqual([])
    }
  })
})

describe('أصول الصور المشار إليها', () => {
  /**
   * عطل بلّغ عنه المستخدم: بطاقتا «شركاء النجاح» تعرضان أيقونة صورة مكسورة.
   * كان `landingPartners` يشير إلى `/partner-jada30-new.png` و
   * `/partner-bank-new.png` ولا وجود لهما في `public/` — والمتصفّح لا يشتكي،
   * بل يعرض النصّ البديل، فيمرّ العطل إلى الإنتاج بلا أن يوقفه بناء ولا اختبار.
   */
  it('كل مسار صورة في الشيفرة له ملف فعلي في public', () => {
    const publicDir = resolve(APPS, 'web/public')
    const webSrc = resolve(APPS, 'web')
    const missing: string[] = []

    // ملفات الواجهة وحدها وبلا اختبارات: مسارات الأصول في الـAPI تخصّ التخزين
    // السحابي (مفاتيح R2) لا مجلّد public، وما في ملفات الـspec بيانات وهمية.
    const assetFiles = FILES.filter(
      (file) => file.startsWith(webSrc) && !/\.spec\.tsx?$/.test(file),
    )

    for (const file of assetFiles) {
      const source = readFileSync(file, 'utf8')
      // مسارات جذرية لأصول ثابتة داخل نصوص الشيفرة.
      for (const [, url] of source.matchAll(
        /['"`](\/[\w./-]+\.(?:png|jpe?g|svg|webp|avif|gif))['"`]/g,
      )) {
        // `noUncheckedIndexedAccess` يجعل التقاط التعبير `string | undefined`.
        if (!url) continue
        if (!existsSync(join(publicDir, url))) {
          missing.push(`${url}  ←  ${file.replace(APPS, 'apps')}`)
        }
      }
    }

    expect(missing, `أصول مفقودة:\n${missing.join('\n')}`).toEqual([])
  })
})
