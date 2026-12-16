import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { MentorSubmissionsCenter } from './mentorSubmissionsCenter'

/**
 * تسليمات المعسكرات وتقييماتها للإدارة — المركز نفسه الذي يستعمله المرشد.
 *
 * الخادم يمنح الأدمن النطاق كاملاً، ومنه وحده يمرّ القرار الذي لا يملكه المرشد:
 * سحب أساس شهادة صادرة (بإقرار صريح يُسجَّل باسمه). لا منطق مكرّر هنا.
 */
export function AdminSubmissions() {
  return (
    <Container>
      <PageHeader title="التسليمات والتقييمات" />
      <MentorSubmissionsCenter audience="admin" />
    </Container>
  )
}
