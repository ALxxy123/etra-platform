import Image from 'next/image'
import {
  Check,
  CircleUserRound,
  FileCheck2,
  FileText,
  GitBranch,
  Layout,
  ShieldCheck,
  Sparkles,
  Target,
  Workflow,
} from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideTitle, StorysetCredit } from '../../../components/presentation/SlidePrimitives'

export function Slide22AcceptanceCriteria() {
  const criteria = [
    'تعرض المستشارين',
    'يظهر التخصص بوضوح',
    'يمكن فتح ملف المستشار',
    'تعمل على الجوال',
    'يوجد Loading State',
    'يوجد Empty State',
    'لا توجد أخطاء ظاهرة',
  ]

  return (
    <SlideFrame number={22} title="متى نقول إن الـFeature خلصت؟" className="acceptance-slide">
      <SlideTitle eyebrow="وضوح تعريف الإنجاز">متى نقول إن الـFeature خلصت؟</SlideTitle>
      <div className="acceptance-layout">
        <div className="acceptance-feature reveal reveal--2">
          <FileCheck2 aria-hidden="true" />
          <span>FEATURE</span>
          <h2>صفحة المستشارين</h2>
          <p>Definition of Done</p>
        </div>
        <ul className="acceptance-list">
          {criteria.map((item, index) => (
            <li className={`reveal reveal--${(index % 4) + 1}`} key={item}>
              <Check aria-hidden="true" /><span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="acceptance-bottom reveal reveal--5">
        <span>بدل: «سو لي صفحة حلوة»</span>
        <strong>نحدد معايير القبول.</strong>
      </div>
    </SlideFrame>
  )
}

export function Slide23TaskBreakdown() {
  const tasks = [
    ['01', 'Project Setup'], ['02', 'Layout'], ['03', 'Home'], ['04', 'Consultants'],
    ['05', 'Profile'], ['06', 'Authentication'], ['07', 'Database'], ['08', 'Booking'],
    ['09', 'Dashboard'], ['10', 'QA'], ['11', 'Deploy'],
  ]

  return (
    <SlideFrame number={23} title="نحوّل الخطة إلى مهام" tone="dark" className="tasks-slide">
      <SlideTitle eyebrow="الترتيب يقلّل إعادة العمل" inverted>نحوّل الخطة إلى مهام</SlideTitle>
      <div className="task-path" dir="ltr">
        {tasks.map(([number, label], index) => (
          <section className={`task-node task-node--${index + 1} reveal reveal--${(index % 5) + 1}`} key={number}>
            <span>{number}</span><strong>{label}</strong>
          </section>
        ))}
        <div className="task-path__line" aria-hidden="true" />
      </div>
      <p className="tasks-footer reveal reveal--5">كل مهمة تبدأ من قرار واضح وتنتهي بنتيجة قابلة للفحص.</p>
    </SlideFrame>
  )
}

export function Slide24Pitch() {
  return (
    <SlideFrame number={24} title="تقدر تشرح منتجك في 30 ثانية؟" className="pitch-slide">
      <SlideTitle eyebrow="اختبار الوضوح">تقدر تشرح منتجك في 30 ثانية؟</SlideTitle>
      <blockquote className="pitch-formula reveal reveal--2">
        <p>منتجي يساعد <strong>[المستخدم]</strong></p>
        <p>الذي يعاني من <strong>[المشكلة]</strong></p>
        <p>عن طريق <strong>[الحل]</strong>.</p>
        <p>والنسخة الأولى تركز على <strong>[القيمة الأساسية]</strong>.</p>
      </blockquote>
      <div className="pitch-timer reveal reveal--3" aria-label="30 ثانية">
        <span>30</span><small>SEC</small>
      </div>
    </SlideFrame>
  )
}

export function Slide25Deliverables() {
  const outputs = [
    { label: 'Idea Discovery', icon: Sparkles },
    { label: 'Target User', icon: CircleUserRound },
    { label: 'Value Proposition', icon: Target },
    { label: 'MVP Scope', icon: ShieldCheck },
    { label: 'PRD', icon: FileText },
    { label: 'User Flow', icon: Workflow },
    { label: 'Pages Map', icon: Layout },
    { label: 'Task Plan', icon: GitBranch },
  ]

  return (
    <SlideFrame number={25} title="وش خرجنا فيه اليوم؟" className="deliverables-slide">
      <div className="deliverables-copy">
        <SlideTitle eyebrow="من فكرة إلى خطة">وش خرجنا فيه اليوم؟</SlideTitle>
        <div className="deliverables-list">
          {outputs.map(({ label, icon: Icon }, index) => (
            <span className={`reveal reveal--${(index % 4) + 1}`} key={label}><Icon aria-hidden="true" />{label}</span>
          ))}
        </div>
      </div>
      <div className="deliverables-visual reveal reveal--2">
        <div aria-hidden="true" className="deliverables-halo" />
        <Image src="/illustrations/project-stages-amico.svg" alt="رسم يوضح مراحل تحويل الفكرة إلى مشروع" width={700} height={700} />
        <StorysetCredit />
      </div>
    </SlideFrame>
  )
}
