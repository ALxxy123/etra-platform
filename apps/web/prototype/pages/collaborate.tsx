import { COLLABORATION_FORMS } from '@etra/constants'
import { ExternalLink, GraduationCap, Presentation } from 'lucide-react'
import { useEffect } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ClosedNotice } from '../components/ClosedNotice/ClosedNotice'
import { Container } from '../components/Container/Container'
import {
  REGISTRATION_GATES,
  usePublicSettings,
  type PublicSettings,
} from '../lib/publicSettings'
import './collaborate.css'

/**
 * تعاون مع إترا — مساران اثنان لا أكثر.
 *
 * ## لماذا صفحة مستقلة
 *
 * الطلبان يخصّان **مقدّمي** التجارب لا مشتريها: متخصّص يقترح معسكراً، ونادٍ
 * يقترح شراكة. وضعهما في الرئيسية كان سيقحم قارئاً جاء يشتري في نموذج لا
 * يخصّه، ووضعهما في «عن إترا» كان سيدفن نداءً في وثيقة تعريفية. فالرئيسية
 * تحمل نداءً من سطرين، والتفصيل هنا.
 *
 * وهي الصفحة الثالثة من صنفها بعد `/mentor-join` و`/ambassador-join`، ولا
 * تُدمَج بهما: تلك انضمامٌ **فردي** إلى المنصة بحساب ودور، وهذه اقتراح برنامج
 * أو شراكة جهة — قمعان مختلفان يصلان جهتين مختلفتين.
 *
 * ## النموذج خارجي
 *
 * لا مسار باكند يستقبل الطلبين اليوم، فالوجهة نموذج Jotform يصل فريق إترا
 * مباشرة. الرابط يُفتح في تبويب جديد ويُصرَّح بأنه نموذج خارجي — والزائر يعرف
 * إلى أين يذهب قبل أن يضغط، لا بعده. والعنوانان في `@etra/constants`.
 *
 * ## الإغلاق من لوحة الأدمن
 *
 * لكل مسار بوّابة في إعدادات المنصة. وحين تُغلق تبقى البطاقة بشرحها ونقاطها
 * ويُستبدل النداء وحده بلوحة «مغلق» — الزائر يفهم ما البرنامج ولماذا لا يستطيع
 * التقديم الآن، بدل أن يجد بطاقة اختفت بلا أثر.
 *
 * وبما أن النموذج خارجي فلا مسار عندنا يرفض الإرسال: الإغلاق هنا **إخفاء نداء
 * لا منع إرسال**، ومن يحتفظ برابط Jotform يظل قادراً عليه ما لم يُوقَف النموذج
 * هناك. التنبيه بهذا مكتوب تحت المفتاحين في لوحة الأدمن.
 */

function setMetaDescription(content: string) {
  let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (!tag) {
    tag = document.createElement('meta')
    tag.name = 'description'
    document.head.appendChild(tag)
  }
  tag.content = content
}

/**
 * العنوان والوصف يطابقان `STATIC_PAGES['/collaborate']` في
 * `apps/api/.../seo.service.ts` — وهو من يحقنهما في الإنتاج لكراولرات لا
 * تشغّل JavaScript. هذا الخطّاف للمتصفّح وحده (شريط التبويب والمفضّلة).
 */
function useCollaborateSeo() {
  useEffect(() => {
    const prev = document.title
    document.title = 'تعاون مع إترا | معسكرات وشراكات جامعية'
    setMetaDescription(
      'تعاون مع إترا لتقديم معسكر تدريبي أو إقامة شراكة وفعالية مشتركة مع نادٍ أو جهة طلابية.',
    )
    return () => {
      document.title = prev
    }
  }, [])
}

type CollaborationTrack = {
  id: string
  icon: LucideIcon
  eyebrow: string
  title: string
  description: string
  points: readonly string[]
  cta: string
  href: string
  /** بوّابة هذا المسار في إعدادات المنصة — مفتاح الفتح ومفتاح رسالة الإغلاق. */
  openKey: keyof PublicSettings
  noteKey: keyof PublicSettings
  /**
   * نصّ الإغلاق حين لا يكتب الأدمن رسالة. لكل مسار نصّه لا نصٌّ عام: من جاء
   * يقترح معسكراً ومن جاء يطلب شراكة لناديه لا يقرآن العذر نفسه.
   */
  closedNote: string
}

const TRACKS: readonly CollaborationTrack[] = [
  {
    id: 'bootcamp-proposal',
    icon: Presentation,
    eyebrow: 'للمتخصّصين',
    title: 'قدّم معسكرك مع إترا',
    description:
      'إذا كنت متخصصًا سعوديًا ولديك خبرة أو محتوى تدريبي مرتبط باحتياجات سوق العمل، يمكنك تقديم مقترح معسكرك ليتم مراجعته من فريق إترا.',
    points: [
      'فكرة المعسكر ومخرجاته والفئة التي يخاطبها',
      'خبرتك العملية وما يثبتها',
      'الصيغة المقترحة: مباشر بدفعة، أو مسجّل يتقدّم فيه المشترك بوتيرته',
    ],
    cta: 'قدّم معسكرك',
    href: COLLABORATION_FORMS.bootcampProposal,
    ...REGISTRATION_GATES.bootcampProposal,
    closedNote:
      'أُغلق استقبال المقترحات مؤقتاً ريثما يفرغ فريق إترا من مراجعة الدفعة الحالية. نفتح الباب من جديد لدفعةٍ قادمة.',
  },
  {
    id: 'club-partnership',
    icon: GraduationCap,
    eyebrow: 'للأندية والجهات الطلابية',
    title: 'تعاون ناديك مع إترا',
    description:
      'للأندية والجهات الطلابية الراغبة في إقامة معسكرات، ورش، فعاليات، مبادرات أو شراكات مشتركة مع إترا.',
    points: [
      'الجهة أو النادي والجامعة التابع لها',
      'نوع التعاون: معسكر، ورشة، فعالية، أو مبادرة',
      'الموعد المقترح وحجم الحضور المتوقّع',
    ],
    cta: 'قدّم طلب تعاون',
    href: COLLABORATION_FORMS.clubPartnership,
    ...REGISTRATION_GATES.clubPartnership,
    closedNote:
      'أُغلق استقبال طلبات التعاون مؤقتاً ريثما نرتّب جدول الفعاليات القادم مع الجهات المتعاونة حالياً.',
  },
]

export function CollaboratePage() {
  useCollaborateSeo()
  const { settings, loading } = usePublicSettings()

  return (
    <div className="collaborate-page">
      <section
        className="collaborate-hero"
        aria-labelledby="collaborate-hero-title"
      >
        <Container>
          <p className="collaborate-hero__eyebrow">شراكات وبرامج مشتركة</p>
          <h1 id="collaborate-hero-title" className="collaborate-hero__title">
            تعاون مع إترا
          </h1>
          <p className="collaborate-hero__lead">
            نفتح المجال للخبراء والجهات الطلابية لصناعة تجارب وبرامج ذات أثر
            حقيقي مع إترا.
          </p>
        </Container>
      </section>

      <section
        className="collaborate-tracks"
        aria-labelledby="collaborate-tracks-title"
      >
        <Container>
          <h2 id="collaborate-tracks-title" className="collaborate-tracks__title">
            اختر المسار الذي يناسبك
          </h2>
          <p className="collaborate-tracks__sub">
            مساران اثنان، ولكلٍّ منهما نموذجه. يصل طلبك فريق إترا مباشرة،
            ونتواصل معك بعد المراجعة.
          </p>

          <div className="collaborate-cards">
            {TRACKS.map((track) => {
              const Icon = track.icon
              const open = settings[track.openKey] as boolean
              const note = (settings[track.noteKey] as string).trim()
              return (
                <article
                  key={track.id}
                  id={track.id}
                  className="collaborate-card"
                  aria-labelledby={`${track.id}-title`}
                >
                  <span className="collaborate-card__icon" aria-hidden>
                    <Icon size={24} strokeWidth={1.8} />
                  </span>
                  <p className="collaborate-card__eyebrow">{track.eyebrow}</p>
                  <h3 id={`${track.id}-title`} className="collaborate-card__title">
                    {track.title}
                  </h3>
                  <p className="collaborate-card__text">{track.description}</p>
                  <ul className="collaborate-card__points">
                    {track.points.map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                  {/*
                    أثناء انتظار الإعدادات لا نصيّر شيئاً مكان النداء: إظهار
                    الزرّ ثم سحبه بعد وصول الرد وميضٌ يوهم الزائر أنه أخطأ.
                  */}
                  {loading ? (
                    <div className="collaborate-card__cta-placeholder" aria-hidden />
                  ) : open ? (
                    /*
                      `noopener noreferrer` مع `target="_blank"`: الأول يمنع
                      الصفحة المفتوحة من الوصول إلى `window.opener`، والثاني
                      يمنع تسريب مسار الإحالة.
                    */
                    <a
                      className="collaborate-card__cta"
                      href={track.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span>{track.cta}</span>
                      {/* مؤشّر الفتح الخارجي مرئي ومُعلن معاً: الأيقونة زخرفية،
                          والنصّ المخفي يبلّغ قارئ الشاشة بما لا تقوله الأيقونة. */}
                      <ExternalLink size={16} strokeWidth={2} aria-hidden />
                      <span className="visually-hidden">
                        (يفتح نموذج Jotform في تبويب جديد)
                      </span>
                    </a>
                  ) : (
                    <ClosedNotice
                      title="التقديم مغلق حالياً"
                      note={note || track.closedNote}
                      variant="inline"
                      className="collaborate-card__closed"
                    />
                  )}
                </article>
              )
            })}
          </div>
        </Container>
      </section>
    </div>
  )
}
