/**
 * رابط الصورة الشخصية بالمقاس المطلوب.
 *
 * صور «الدخول بقوقل» تصل بمقاس ٩٦ بكسل (\`…=s96-c\` أو مقطع \`/s96-c/\`)،
 * فتتحبّب في الدائرة الكبيرة وتسوء جداً حين تُكبَّر. قوقل يقدّم المقاس الذي
 * يُطلب في الرابط نفسه، فنطلب ما يحتاجه العرض فعلاً. وصور الرفع عندنا
 * محفوظة ٤٠٠–٨٠٠ بكسل فتمرّ كما هي.
 */
export function photoUrlAt(src: string, px: number): string {
  let url: URL
  try {
    url = new URL(src, 'https://etra.sa')
  } catch {
    return src
  }
  if (!/(^|\.)googleusercontent\.com$/.test(url.hostname)) return src
  const size = `s${Math.round(px)}-c`
  if (/=s\d+(-[a-z0-9-]+)?$/i.test(url.pathname)) {
    url.pathname = url.pathname.replace(/=s\d+(-[a-z0-9-]+)?$/i, `=${size}`)
  } else if (/\/s\d+(-[a-z0-9-]+)?\//i.test(url.pathname)) {
    url.pathname = url.pathname.replace(/\/s\d+(-[a-z0-9-]+)?\//i, `/${size}/`)
  } else {
    url.pathname = `${url.pathname}=${size}`
  }
  return url.toString()
}
