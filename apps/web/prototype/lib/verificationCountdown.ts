export function verificationCountdown(iso: string | null, now: number): string {
  const end = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(end)) return 'غير متاح'
  const remaining = end - now
  if (remaining <= 0) return 'انتهى التفعيل — الخصم غير متاح'
  const minutes = Math.ceil(remaining / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  return `متبقي ${days} يوم و${hours} ساعة و${minutes % 60} دقيقة`
}
