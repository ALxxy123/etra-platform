import { formatArNumber } from './formatAr'

/**
 * أثر تغيير مرشد المعسكر كما يعيده `GET /courses/:id/mentor-handover/preview`.
 * يحسبه الخادم بشروط الحفظ نفسها، فلا تعد النافذة بشيء لا يفعله الحفظ.
 */
export type MentorHandoverPreview = {
  changes: boolean
  from: { id: string; fullName: string } | null
  to: { id: string; fullName: string } | null
  enrollments: { moving: number; keptWithOtherMentor: number }
  sessions: { futureMoving: number; pastStaying: number }
}

export function handoverPreviewPath(courseId: string, mentorId: string | null): string {
  const base = `/courses/${courseId}/mentor-handover/preview`
  return mentorId ? `${base}?mentorId=${encodeURIComponent(mentorId)}` : base
}

/** «طالب واحد» · «طالبان» · «٣ طلاب» · «١١ طالباً». */
function students(n: number): string {
  if (n === 1) return 'طالب واحد'
  if (n === 2) return 'طالبان'
  if (n >= 3 && n <= 10) return `${formatArNumber(n)} طلاب`
  return `${formatArNumber(n)} طالباً`
}

/** «جلسة واحدة» · «جلستان» · «٣ جلسات» · «١١ جلسة». */
function sessions(n: number): string {
  if (n === 1) return 'جلسة واحدة'
  if (n === 2) return 'جلستان'
  if (n >= 3 && n <= 10) return `${formatArNumber(n)} جلسات`
  return `${formatArNumber(n)} جلسة`
}

export type HandoverLine = { tone: 'move' | 'stay' | 'note'; text: string }

/**
 * ما سيحدث عند الحفظ، سطراً سطراً — ما ينتقل أولاً ثم ما يبقى ثم الأثر على
 * المحادثات. الصفر لا يُذكر إلا حين يطمئن («لا ينتقل أي طالب») لا حين يُربك.
 *
 * الجمل تبدأ بالفعل («ينتقل ٥ طلاب»، «تبقى الجلسات المنتهية (جلستان)»): الفعل
 * المتقدّم مفرد مع أي عدد، والعدد بين قوسين لا يحتاج صفة تطابقه — فتبقى الجملة
 * صحيحة من واحد إلى مئة بلا فروع لكل صيغة.
 */
export function handoverLines(preview: MentorHandoverPreview): HandoverLine[] {
  const to = preview.to?.fullName ?? null
  const from = preview.from?.fullName ?? null
  const lines: HandoverLine[] = []

  lines.push(
    preview.enrollments.moving
      ? {
          tone: 'move',
          text: to
            ? `ينتقل ${students(preview.enrollments.moving)} إلى ${to} — في «طلابي» والمحادثة ومراجعة الواجبات.`
            : `يصير ${students(preview.enrollments.moving)} بلا مرشد مسنَد.`,
        }
      : { tone: 'stay', text: 'لا ينتقل أي طالب بتسجيل نشط.' },
  )

  if (preview.enrollments.keptWithOtherMentor) {
    lines.push({
      tone: 'stay',
      text: `يبقى ${students(preview.enrollments.keptWithOtherMentor)} على إسناد فردي لمرشد آخر كما هو.`,
    })
  }

  if (to) {
    lines.push(
      preview.sessions.futureMoving
        ? {
            tone: 'move',
            text: `تنتقل إلى ${to} إدارة الجلسات القادمة (${sessions(preview.sessions.futureMoving)}).`,
          }
        : { tone: 'stay', text: 'لا جلسات قادمة لتنتقل.' },
    )
  } else if (preview.sessions.futureMoving || preview.sessions.pastStaying) {
    lines.push({
      tone: 'note',
      text: 'تبقى الجلسات عند مرشدها الحالي حتى تُسند المعسكر لمرشد جديد.',
    })
  }

  if (preview.sessions.pastStaying) {
    lines.push({
      tone: 'stay',
      text: `تبقى الجلسات المنتهية (${sessions(preview.sessions.pastStaying)}) باسم من قدّمها${from ? ` — ${from}` : ''}، ليرفع تسجيلها وملخّصها.`,
    })
  }

  if (from) {
    lines.push({
      tone: 'note',
      text: `محادثات ${from} مع طلاب هذا المعسكر تصير للقراءة فقط ما لم تجمعهم علاقة إرشاد أخرى.`,
    })
  }
  return lines
}
