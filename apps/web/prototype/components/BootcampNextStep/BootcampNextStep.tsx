import { Link } from 'react-router-dom'
import { CalendarClock, CircleAlert, Hourglass, PlayCircle } from 'lucide-react'
import { JoinButton } from '../BootcampRoadmap/BootcampRoadmap'
import { safeExternalUrl, type BootcampAgenda, type LearnerCourseWork } from '../../lib/bootcampLearning'
import { formatCountdown, msUntilStart, type BootcampSession } from '../../lib/bootcampSession'
import { formatBootcampDateTime } from '../../lib/bootcamps'
import { formatArNumber } from '../../lib/formatAr'
import type { DiscordLive } from '../../lib/useDiscordLive'
import './BootcampNextStep.css'

/**
 * «خطوتك التالية» — أول ما يراه المشترك في صفحة معسكره.
 *
 * تجيب عن ثلاثة أسئلة قبل أي تمرير: ما خطوتي التالية؟ متى جلستي؟ ما المتأخّر؟
 * الخطوة واحدة بإجراء واحد (`bootcampAgenda` تختارها بالأولوية)، والحقائق
 * الثلاث تحتها سطراً سطراً بروابط إلى أقسامها في الصفحة نفسها. وحلّت محلّ
 * بطاقتَي «جلستك القادمة» و«تعويض الجلسات» — كانتا تقولان جزءاً من هذا في
 * موضعين.
 */

type Props = {
  agenda: BootcampAgenda
  now: Date
  courseId: string
  /** رابط ديسكورد المعسكر العام — يُستعمل حين لا رابط خاصّ للجلسة. */
  fallbackUrl: string | null
  /** المعسكر المسجّل بلا جلسات مباشرة: سطر الجلسة لا معنى له. */
  recorded: boolean
  /** معسكر مفعّل عليه Discord: الدخول عبر مسار البث المحروس. */
  discord?: DiscordLive
}

type Tone = 'live' | 'soon' | 'alert' | 'calm' | 'done'

type StepView = {
  tone: Tone
  eyebrow: string
  title: string
  detail: string
  action: React.ReactNode
}

function workLabel(row: LearnerCourseWork): string {
  return row.kind === 'PROJECT' ? 'المشروع' : 'الواجب'
}

function workLink(row: LearnerCourseWork, text: string) {
  return (
    <a className="etra-btn etra-btn--primary etra-btn--sm" href={`#work-${row.id}`}>
      {text}
    </a>
  )
}

function sessionWhen(session: BootcampSession, now: Date): string {
  const left = msUntilStart(session, now)
  const when = formatBootcampDateTime(session.startAt)
  if (left !== null && left > 0) return `${when} · باقي ${formatCountdown(left)}`
  return when
}

function stepView({ agenda, now, courseId, fallbackUrl, discord }: Props): StepView {
  const { step } = agenda
  switch (step.kind) {
    case 'JOIN':
      return {
        tone: step.live ? 'live' : 'soon',
        eyebrow: step.live ? 'مباشر الآن' : 'تبدأ قريباً',
        title: step.live ? `بدأ بثّ «${step.session.title}»` : `«${step.session.title}» على وشك البدء`,
        detail: step.live
          ? 'ادخل الآن — حضورك يُسجَّل حين تضغط زرّ الدخول.'
          : `تبدأ خلال ${formatCountdown(msUntilStart(step.session, now) ?? 0)} — الدخول مفتوح الآن.`,
        action: <JoinButton session={step.session} live={step.live} fallbackUrl={fallbackUrl} discord={discord} />,
      }
    case 'OVERDUE':
      return {
        tone: 'alert',
        eyebrow: step.work.isRequired ? 'متأخّر · مطلوب للشهادة' : 'متأخّر',
        title: `سلّم ${workLabel(step.work)} «${step.work.title}»`,
        detail: step.work.dueAt
          ? `كان موعده ${formatBootcampDateTime(step.work.dueAt)} — ما زال بإمكانك التسليم.`
          : 'ما زال بإمكانك التسليم.',
        action: workLink(step.work, 'افتح وسلّم'),
      }
    case 'REVISE':
      return {
        tone: 'alert',
        eyebrow: 'مطلوب تعديل',
        title: `عدّل «${step.work.title}» وأعد تسليمه`,
        detail: step.work.submission?.feedback
          ? 'ترك لك المرشد ملاحظات — تجدها مع التسليم.'
          : 'أعاده المرشد لتعديله قبل تقييمه.',
        action: workLink(step.work, 'اقرأ الملاحظات'),
      }
    case 'DUE_SOON':
      return {
        tone: 'soon',
        eyebrow: step.work.isRequired ? 'قريباً · مطلوب للشهادة' : 'موعده قريب',
        title: `سلّم ${workLabel(step.work)} «${step.work.title}»`,
        detail: `الموعد ${formatBootcampDateTime(step.work.dueAt)} · باقي ${formatCountdown(
          new Date(step.work.dueAt as string).getTime() - now.getTime(),
        )}`,
        action: workLink(step.work, 'ابدأ التسليم'),
      }
    case 'WORK':
      return {
        tone: 'calm',
        eyebrow: step.work.isRequired ? 'مطلوب للشهادة' : 'مهمّة متبقية',
        title: `تابع ${workLabel(step.work)} «${step.work.title}»`,
        detail: step.work.dueAt && Number.isFinite(Date.parse(step.work.dueAt))
          ? `موعد التسليم ${formatBootcampDateTime(step.work.dueAt)} — يمكنك البدء الآن.`
          : 'لم يُحدّد موعد للتسليم — يمكنك البدء الآن.',
        action: workLink(step.work, 'افتح المهمة'),
      }
    case 'CATCH_UP': {
      const url = safeExternalUrl(step.session.recordingUrl)
      return {
        tone: 'calm',
        eyebrow: 'عوّض ما فاتك',
        title: `شاهد تسجيل «${step.session.title}»`,
        detail: 'لم يُسجَّل حضورك في هذه الجلسة — تسجيلها جاهز متى شئت.',
        action: url ? (
          <a className="etra-btn etra-btn--primary etra-btn--sm" href={url} target="_blank" rel="noreferrer noopener">
            <PlayCircle size={16} aria-hidden="true" /> شاهد التسجيل
          </a>
        ) : null,
      }
    }
    case 'LESSON':
      return {
        tone: 'calm',
        eyebrow: 'تابع التعلّم',
        title: step.lesson.title,
        detail: step.lesson.moduleTitle,
        action: (
          <Link
            className="etra-btn etra-btn--primary etra-btn--sm"
            to={`/student/courses/${courseId}/lessons/${step.lesson.lessonId}`}
          >
            تابع الدرس
          </Link>
        ),
      }
    case 'WAIT_SESSION':
      return {
        tone: 'calm',
        eyebrow: 'استعدّ لجلستك',
        title: step.session.title,
        detail: sessionWhen(step.session, now),
        action: (
          <a className="etra-btn etra-btn--secondary etra-btn--sm" href="#sessions">
            خريطة الجلسات
          </a>
        ),
      }
    default:
      return {
        tone: 'done',
        eyebrow: 'أنت على المسار',
        title: 'لا شيء بانتظارك الآن',
        detail: 'سلّمت ما عليك ولا جلسة قادمة بعد — يصلك إشعار بكل جديد.',
        action: null,
      }
  }
}

export function BootcampNextStep(props: Props) {
  const { agenda, now, recorded } = props
  const view = stepView(props)
  const { upcoming, overdue, dueSoon, missed } = agenda

  return (
    <section className={`bc-next bc-next--${view.tone}`} aria-labelledby="bc-next-title">
      <div className="bc-next__step">
        <p className="bc-next__eyebrow">
          {view.tone === 'live' ? <span className="bc-next__pulse" aria-hidden="true" /> : null}
          <span>خطوتك التالية · {view.eyebrow}</span>
        </p>
        <h2 id="bc-next-title">{view.title}</h2>
        <p className="bc-next__detail" role={view.tone === 'live' || view.tone === 'soon' ? 'status' : undefined}>
          {view.detail}
        </p>
        {view.action ? <div className="bc-next__action">{view.action}</div> : null}
      </div>

      <dl className="bc-next__facts">
        {!recorded ? (
          <div className="bc-next__fact">
            <dt>
              <CalendarClock size={16} aria-hidden="true" /> جلستك القادمة
            </dt>
            <dd>
              {upcoming ? (
                <a href="#sessions">
                  <strong>{upcoming.title}</strong>
                  <span>{sessionWhen(upcoming, now)}</span>
                </a>
              ) : (
                <span>لا جلسات قادمة الآن</span>
              )}
            </dd>
          </div>
        ) : null}
        <div className={`bc-next__fact${overdue.length ? ' is-alert' : ''}`}>
          <dt>
            <CircleAlert size={16} aria-hidden="true" /> المتأخّر
          </dt>
          <dd>
            {overdue.length ? (
              <a href={`#work-${overdue[0]!.id}`}>
                <strong>{countWork(overdue.length)}</strong>
                <span>أقدمها «{overdue[0]!.title}»</span>
              </a>
            ) : (
              <span>لا شيء متأخّر</span>
            )}
          </dd>
        </div>
        <div className="bc-next__fact">
          <dt>
            <Hourglass size={16} aria-hidden="true" /> خلال ٣ أيام
          </dt>
          <dd>
            {dueSoon.length ? (
              <a href={`#work-${dueSoon[0]!.id}`}>
                <strong>{countWork(dueSoon.length)}</strong>
                <span>أقربها {formatBootcampDateTime(dueSoon[0]!.dueAt)}</span>
              </a>
            ) : (
              <span>لا مواعيد تسليم قريبة</span>
            )}
          </dd>
        </div>
        {!recorded && missed.length ? (
          <div className="bc-next__fact">
            <dt>
              <PlayCircle size={16} aria-hidden="true" /> للتعويض
            </dt>
            <dd>
              <a href="#recordings">
                <strong>{countMissed(missed.length)}</strong>
                <span>لم يُسجَّل حضورك فيها</span>
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  )
}

/** «واجب واحد» · «واجبان» · «٣ واجبات» — المشاريع والواجبات معاً «مهام». */
function countWork(n: number): string {
  if (n === 1) return 'مهمّة واحدة'
  if (n === 2) return 'مهمّتان'
  if (n <= 10) return `${formatArNumber(n)} مهام`
  return `${formatArNumber(n)} مهمّة`
}

function countMissed(n: number): string {
  if (n === 1) return 'جلسة واحدة'
  if (n === 2) return 'جلستان'
  if (n <= 10) return `${formatArNumber(n)} جلسات`
  return `${formatArNumber(n)} جلسة`
}
