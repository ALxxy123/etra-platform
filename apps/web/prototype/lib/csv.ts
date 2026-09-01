/**
 * تنزيل جدول كملف CSV من المتصفح مباشرة — لا حاجة لنقطة تصدير في الخادم
 * ما دامت البيانات معروضة أصلاً في الصفحة.
 */

/** يعطّل صيغ الجداول ثم يطبّق اقتباس RFC 4180. */
export function escapeCsvCell(
  value: string | number | null | undefined,
): string {
  let text = value === null || value === undefined ? '' : String(value)
  // Excel/Sheets قد يفسّران الحقل كصيغة حتى بعد مسافات أو محارف تحكّم.
  // نضع apostrophe قبل أول محرف خطر مع إبقاء المسافات كما هي.
  const formulaIndex = text.search(/[^ ]/)
  if (formulaIndex >= 0 && /^[=+\-@\t\r\n]/.test(text.slice(formulaIndex))) {
    text = `${text.slice(0, formulaIndex)}'${text.slice(formulaIndex)}`
  }
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function downloadCsv(
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const body = [headers, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n')

  // BOM ضروري ليفتح Excel النص العربي بترميز UTF-8 بدل خربشة
  const blob = new Blob([`﻿${body}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** اسم ملف بتاريخ اليوم — يمنع تكديس ملفات بنفس الاسم في مجلد التنزيلات. */
export function datedFileName(prefix: string): string {
  const today = new Date().toISOString().slice(0, 10)
  return `${prefix}-${today}.csv`
}
