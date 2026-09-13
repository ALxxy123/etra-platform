import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * كل صورة في المنصّة تُرفع من الجهاز — **لا حقول «الصق رابطاً»**.
 *
 * كان في إترا رافعُ صورٍ واحد جيّد (`ProductImageUploader`) لغلاف المنتج
 * وحده. وما عداه بقي حقلاً نصّياً أو لا شيء:
 *
 * - **أيقونة الوسام**: `InputField` بـ`placeholder="https://files.etra.sa/…"`
 *   يطلب رابطاً على تخزيننا نحن — ولا سبيل للأدمن أن يضع فيه شيئاً إلا برفعٍ
 *   يدوي خارج المنصة. فينتهي إلى رابط موقع آخر، أو إلى أوسمة بلا أيقونة.
 * - **غلاف المقال**: `coverImageUrl` عمودٌ في القاعدة، و`blog.dto.ts` يقبله،
 *   و`seo` يضعه في `og:image`، و`postCover` يفضّله — والنموذج لم يرسله قطّ.
 * - **صورة الحساب**: `avatarUrl` تقرؤه المدوّنة والمجتمع والمحادثات
 *   والمعسكرات، وبلا واجهة رفع لا يملؤه إلا الدخول بقوقل.
 */

const read = (name: string) =>
  readFileSync(resolve(import.meta.dirname, name), 'utf8')

describe('أيقونة الوسام', () => {
  const source = read('adminBadges.tsx')

  it('تُرفع من الجهاز لا تُلصق رابطاً', () => {
    expect(source).toContain('spec="badgeIcon"')
    expect(source).not.toContain('رابط الأيقونة')
    expect(source).not.toContain('https://files.etra.sa/...')
  })

  it('قصٌّ لم يُعتمد يقفل الحفظ فلا يُحفظ الرابط القديم بصمت', () => {
    expect(source).toContain('onBusyChange={setIconBusy}')
    expect(source).toContain('busyId !== null || iconBusy')
  })
})

describe('غلاف المقال', () => {
  const source = read('admin/AdminBlog.tsx')

  it('النموذج يحمل الغلاف ويرسله للخادم', () => {
    expect(source).toContain('spec="blogCover"')
    expect(source).toContain('coverImageUrl: form.coverImageUrl || undefined')
  })

  it('غلافٌ لم يُعتمد يقفل النشر', () => {
    expect(source).toContain('busyId !== null || coverBusy')
  })

  /**
   * الشاشة كانت تُنشئ وتنشر وتحذف بلا تعديل، فمقالٌ نُشر قبل إضافة الغلاف
   * لا يمكن أن يناله أبداً — ولا يُصلَح خطأ إملائي في عنوانه إلا بحذفه
   * وضياع تعليقاته ومشاهداته ورابطه.
   */
  it('المقال القائم قابل للتعديل — لا حذفٌ وإعادةُ كتابة', () => {
    expect(source).toContain('openEditPost')
    expect(source).toContain('backendPatch(`/blog/posts/${editingId}`, body)')
    expect(source).toContain('"حفظ التعديلات"')
  })
})

describe('صورة الحساب', () => {
  const student = read('studentScreens.tsx')
  const mentor = read('mentorScreens.tsx')

  it('الطالب والمرشد كلاهما يرفع صورته', () => {
    for (const source of [student, mentor]) {
      expect(source).toContain('spec="avatar"')
      expect(source).toContain('onBusyChange={setAvatarBusy}')
    }
  })

  /**
   * `updateProfile` في الباكند يتجاهل `undefined` صراحةً («لا نمسح حقولاً
   * بالخطأ»)، فالإزالة يجب أن تُرسَل سلسلةً فارغة — وإلا رأى من أزال صورته
   * أنها باقية بعد الحفظ.
   */
  it('إزالة الصورة تُرسَل فارغةً لا `undefined`', () => {
    for (const source of [student, mentor]) {
      expect(source).toContain("avatarUrl: avatarUrl ?? ''")
    }
  })

  it('الجلسة تحمل الصورة فتتغيّر فوراً بلا إعادة دخول', () => {
    const cart = readFileSync(
      resolve(import.meta.dirname, '../lib/cartStorage.ts'),
      'utf8',
    )
    expect(cart).toContain('avatarUrl?: string | null')
    for (const source of [student, mentor]) {
      expect(source).toContain('avatarUrl: updated.avatarUrl ?? null')
    }
  })
})

describe('عرض الصورة الرمزية', () => {
  const avatar = readFileSync(
    resolve(import.meta.dirname, '../components/Avatar/Avatar.tsx'),
    'utf8',
  )

  it('لا يُقرأ الحرف الأوّل معزولاً لقارئ الشاشة', () => {
    // كان `aria-hidden={!!src}`: فالحساب بلا صورة يُنطق حرفاً واحداً.
    expect(avatar).not.toContain('aria-hidden={!!src}')
    expect(avatar).toContain('aria-hidden\n')
  })

  it('صورة مكسورة ترجع للحرف لا لأيقونة المتصفّح', () => {
    expect(avatar).toContain('onError={() => setFailed(true)}')
  })

  it('أبعاد محجوزة وتحميل كسول — أداءٌ لا يُدفع ثمنه في كل قائمة', () => {
    expect(avatar).toContain('loading="lazy"')
    expect(avatar).toContain('decoding="async"')
    expect(avatar).toContain('width={px}')
  })

  it('الأسطح التي تقرأ `avatarUrl` تمرّره فعلاً', () => {
    for (const [file, count] of [
      ['collaborationScreens.tsx', 4],
      ['blogScreens.tsx', 2],
    ] as const) {
      const matches = read(file).match(/src=\{[^}]*avatarUrl[^}]*\}/g) ?? []
      expect(matches.length).toBe(count)
    }
  })
})

describe('شعار الشريك', () => {
  const source = read('adminBootcampPartners.tsx')

  it('يُرفع من الجهاز بمواصفة الشعار لا رابطاً ملصوقاً', () => {
    expect(source).toContain('spec="partnerLogo"')
    expect(source).not.toContain('رابط الشعار')
  })

  it('شعارٌ لم يُعتمد يقفل الحفظ', () => {
    expect(read('adminBootcamps.tsx')).toContain('onBusyChange={setPartnerLogoBusy}')
    expect(read('adminBootcamps.tsx')).toContain('busyId !== null || imageBusy || partnerLogoBusy')
  })
})
