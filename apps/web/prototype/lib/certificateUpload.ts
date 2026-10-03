/** Server additionally verifies PDF structure, single page and embedded content. */
export function certificateUploadError(file: Pick<File, 'type' | 'size' | 'name'>): string | null {
  if (file.type !== 'application/pdf' || !/\.pdf$/i.test(file.name)) return 'اختر ملف PDF للشهادة.'
  if (!file.size) return 'ملف الشهادة فارغ.'
  if (file.size > 5 * 1024 * 1024) return 'حجم الشهادة يجب ألا يتجاوز 5 ميجابايت.'
  return null
}
