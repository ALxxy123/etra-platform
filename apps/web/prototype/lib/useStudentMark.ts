import { useMemo } from 'react'
import { formatArPercent } from './formatAr'
import { studentMark, type StudentMark, type StudentStatus } from './studentVerification'
import { useBackendResource } from './useBackendResource'

const NO_STATUS: StudentStatus | null = null

/**
 * حالة التوثيق الطلابي لعرض العلامة في أي شاشة.
 *
 * ### لماذا نداء مستقلّ عن `/users/me`
 *
 * `verified` ليست حقلاً في الحساب بل نتيجة `isStudentActive` على الخادم
 * (توثيقٌ + صلاحية لم تنتهِ). ونسخُها إلى الـJWT كان سيجعل من وثّق للتوّ لا
 * يرى علامته حتى يخرج ويدخل، ومن انتهت صلاحيته يراها بعد انتهائها.
 *
 * ⚠️ **يفشل صامتاً**: العلامة زينة صحيحة لا محتوى الصفحة. رسالة خطأ حمراء
 * في لوحة الطالب لأن نداءً جانبياً تعثّر ليست في محلّها — وغيابُ العلامة
 * يعادل «غير موثَّق» في العرض، وهو الفرض الآمن.
 */
export function useStudentMark(): {
  mark: StudentMark | null
  status: StudentStatus | null
  loading: boolean
} {
  const resource = useBackendResource<StudentStatus | null>({
    path: '/student-verification/me',
    initial: NO_STATUS,
    isEmpty: () => false,
    errorMessage: '',
  })

  const status = resource.data
  const mark = useMemo(
    () => studentMark(status, new Date(), formatArPercent),
    [status],
  )

  return { mark, status, loading: resource.status === 'loading' }
}
