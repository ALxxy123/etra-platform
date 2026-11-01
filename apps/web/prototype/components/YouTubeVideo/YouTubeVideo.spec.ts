import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  YOUTUBE_EMBED_HOST,
  formatPlayerTime,
  youtubePlayerVars,
} from '../../lib/youtubePlayer'

const read = (path: string) =>
  readFileSync(resolve(import.meta.dirname, path), 'utf8')

const component = read('./YouTubeVideo.tsx')
const styles = read('./YouTubeVideo.css')
const player = read('../../lib/youtubePlayer.ts')
// مصدر الحقيقة لترويسات الأمن وحدة مستقلّة في الباكند.
const securityHeaders = read('../../../../api/src/config/security-headers.ts')

/**
 * دروس المعسكرات مدفوعة، ومشغّل YouTube الأصلي يعرض فوقها اسم القناة وزرّ
 * «Watch on YouTube» وقائمة «نسخ رابط الفيديو» — أي أنه يسلّم رابط المحتوى
 * المدفوع لكل من يفتح الدرس، وملء الشاشة فيه يخرج بالطالب إلى youtube.com.
 *
 * ما يمنع ذلك ثلاثة أشياء لا يصحّ أن يسقط أيّها بإعادة صياغة عابرة: إطفاء
 * واجهة YouTube، وحاجز يبتلع النقرات قبل بلوغ الإطار، وملء شاشة يُطلب على
 * غلافنا نحن.
 */
describe('مشغّل درس YouTube — لا رابط يخرج بالطالب', () => {
  it('يُطفئ واجهة YouTube كلّها فلا يظهر زرّ «Watch on YouTube»', () => {
    const vars = youtubePlayerVars()
    expect(vars.controls).toBe(0)
    expect(vars.fs).toBe(0)
    expect(vars.rel).toBe(0)
    expect(vars.iv_load_policy).toBe(3)
  })

  it('يضع حاجزاً يبتلع النقر واليمين قبل أن يبلغ إطار YouTube', () => {
    expect(component).toContain('yt-video__shield')
    expect(component).toContain('onContextMenu')
    expect(styles).toContain('.yt-video__shield')
  })

  it('يطلب ملء الشاشة على غلافنا لا على إطار YouTube', () => {
    expect(component).toContain('enterNativeFullscreen(wrapper)')
    expect(component).not.toContain('allowFullScreen')
    expect(styles).toContain('.yt-video:fullscreen')
  })

  /*
   * شكوى طالبة على آيباد من داخل تيليجرام: الزرّ كان يُخفى حيث لا تعمل
   * Fullscreen API، فلا طريقة لتكبير الشرح (إطار YouTube محجوب عن النقر عمداً).
   */
  it('يُبقي زرّ ملء الشاشة ظاهراً ويحتاط بملء النافذة حيث لا تعمل الواجهة', () => {
    expect(component).not.toContain('fullscreenSupported')
    expect(component).toContain("setFullscreenMode('window')")
    expect(component).toContain('yt-video--window-fullscreen')
    expect(styles).toMatch(/\.yt-video--window-fullscreen\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0/s)
    // سلفٌ بـtransform أو backdrop-filter يحبس position: fixed داخله
    expect(styles).toMatch(
      /:where\(\*\):has\(\.yt-video--window-fullscreen\)\s*\{[^}]*transform:\s*none[^}]*backdrop-filter:\s*none/s,
    )
  })

  it('لا يجمع :fullscreen مع المسبوق في قائمة واحدة فيسقطا معاً', () => {
    expect(styles).not.toMatch(/:fullscreen,\s*\n?\s*\.yt-video:-webkit-full-screen/)
  })

  it('يستعمل نطاق التضمين المحسّن للخصوصية', () => {
    expect(YOUTUBE_EMBED_HOST).toBe('https://www.youtube-nocookie.com')
    expect(component).toContain('host: YOUTUBE_EMBED_HOST')
  })

  /*
   * الحجب شائع (موانع الإعلانات تحجب نطاق YouTube)، و`onerror` لا يُطلق في كل
   * حالاته. بلا مهلةٍ وفشلٍ صريح يبقى الطالب أمام مستطيل أسود بلا تفسير.
   */
  it('يفشل صراحةً برسالة مفهومة حين يُحجب المشغّل', () => {
    expect(player).toContain('youtube_api_timeout')
    expect(player).toContain('youtube_api_blocked')
    expect(component).toContain('تعذّر تحميل مشغّل الفيديو')
  })

  it('لا يبني رابط تضمين بنفسه — الواجهة البرمجية تبنيه بوسائطنا', () => {
    expect(component).not.toContain('/embed/')
    expect(player).not.toContain('/embed/')
  })
})

describe('السياسة التي تسمح للمشغّل بالعمل', () => {
  /*
   * `fullscreen=(self)` وحدها كانت تمنع الإطار من ملء الشاشة، فيستبدل YouTube
   * الزرَّ بـ«Watch on YouTube»: سياستنا نحن هي ما كان يدفع الطالب خارج إترا.
   */
  it('تفوّض ملء الشاشة والتشغيل لإطارات الفيديو', () => {
    expect(securityHeaders).toContain("delegated('fullscreen')")
    expect(securityHeaders).toContain("delegated('autoplay')")
    expect(securityHeaders).toContain('https://www.youtube-nocookie.com')
  })
})

describe('عرض الوقت', () => {
  it('يطبع الدقائق والثواني، والساعة عند بلوغها فقط', () => {
    expect(formatPlayerTime(0)).toBe('0:00')
    expect(formatPlayerTime(9)).toBe('0:09')
    expect(formatPlayerTime(249)).toBe('4:09')
    expect(formatPlayerTime(3849)).toBe('1:04:09')
  })

  it('لا يطبع قيمة مشوّهة قبل معرفة المدّة', () => {
    expect(formatPlayerTime(Number.NaN)).toBe('0:00')
    expect(formatPlayerTime(-5)).toBe('0:00')
  })
})

/**
 * كل فشلٍ كان يُعرض برسالة «مانع الإعلانات»، حتى فيديو منع صاحبه التضمين
 * (`Y1EHRVPcg4U`، 2026-11-01) — فيعطّل الطالب إضافاته بلا فائدة. الرسالة
 * تتبع سبب الفشل لأن الحلّ عند طرفٍ مختلف.
 */
describe('رسالة الفشل تتبع سببه', async () => {
  const React = await import('react')
  ;(globalThis as typeof globalThis & { React: typeof React }).React = React
  const { youtubeFailure } = await import('./YouTubeVideo')

  it('100 و101 و150 = الفيديو نفسه غير متاح، لا جهاز الطالب', () => {
    expect(youtubeFailure(100)).toBe('unavailable')
    expect(youtubeFailure(101)).toBe('unavailable')
    expect(youtubeFailure(150)).toBe('unavailable')
  })

  it('غيرها خطأ تشغيل عابر', () => {
    expect(youtubeFailure(2)).toBe('playback')
    expect(youtubeFailure(5)).toBe('playback')
  })

  it('رسالة مانع الإعلانات محصورة في فشل تحميل السكربت', () => {
    expect(component).toContain("setFailure('blocked')")
    expect(component).toContain('setFailure(youtubeFailure(event.data))')
  })
})
