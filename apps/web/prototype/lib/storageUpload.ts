import { backendPost } from './backendClient'

/**
 * رفع ملف إلى التخزين برابط موقّع: الخادم يصدر التذكرة، والمتصفّح يرفع
 * مباشرة إلى R2 فلا يمرّ الملف بالـAPI.
 *
 * `Content-Type` جزء من التوقيع — أي اختلاف عمّا طُلب في التذكرة يجعل R2
 * يرفض الرفع، فيُرسَل النوع نفسه في الطلبين.
 *
 * @returns الرابط العام الصالح للحفظ في قاعدة البيانات.
 */
export async function uploadFileToStorage(file: File): Promise<string> {
  const contentType = file.type || 'application/octet-stream'
  const ticket = await backendPost<{ uploadUrl: string; publicUrl: string }>(
    '/storage/file/upload',
    { fileName: file.name, contentType },
  )
  const put = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  })
  if (!put.ok) throw new Error(`رفض التخزين الرفع (${put.status})`)
  return ticket.publicUrl
}
