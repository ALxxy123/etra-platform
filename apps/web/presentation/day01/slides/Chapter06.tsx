import { Check, FileText, GitBranch, ShieldCheck, Target, Workflow } from 'lucide-react'
import { SlideFrame } from '../../../components/presentation/SlideFrame'
import { SlideIllustration } from '../../../components/presentation/SlideIllustration'
import { SlideTitle } from '../../../components/presentation/SlidePrimitives'

export function Slide22AcceptanceCriteria() {
  const criteria = ['تعرض المستشارين', 'يظهر التخصص بوضوح', 'يمكن فتح ملف المستشار', 'تعمل على الجوال', 'تظهر حالات التحميل والفراغ', 'لا توجد أخطاء ظاهرة']

  return (
    <SlideFrame number={22} title="متى نقول إن الـFeature خلصت؟" className="acceptance-slide">
      <div className="acceptance-composition">
        <SlideTitle eyebrow="وضوح تعريف الإنجاز">متى نقول إن الـFeature خلصت؟</SlideTitle>
        <div className="etra-layout-compare acceptance-compare">
          <section className="acceptance-requirement reveal reveal--2" aria-labelledby="acceptance-requirement-label">
            <h2 className="acceptance-label" id="acceptance-requirement-label">REQUIREMENT</h2>
            <h3>صفحة المستشارين</h3>
            <p>نحتاج صفحة واضحة تساعد المستخدم على اكتشاف المستشار المناسب.</p>
          </section>
          <section className="acceptance-check reveal reveal--3" aria-labelledby="acceptance-check-label">
            <h2 className="acceptance-label" id="acceptance-check-label">ACCEPTANCE CHECK</h2>
            <ul>
              {criteria.map((item) => <li key={item}><Check aria-hidden="true" />{item}</li>)}
            </ul>
          </section>
          <SlideIllustration slide={22} className="acceptance-compare__visual" />
        </div>
        <p className="acceptance-summary reveal reveal--5">بدل «سو لي صفحة حلوة»… نحدد نتيجة قابلة للفحص.</p>
      </div>
    </SlideFrame>
  )
}

export function Slide23TaskBreakdown() {
  const stages = [
    { number: '01', title: 'الأساس', tasks: ['إعداد المشروع', 'الهيكل العام'] },
    { number: '02', title: 'التجربة', tasks: ['الرئيسية', 'المستشارون', 'الملف'] },
    { number: '03', title: 'التشغيل', tasks: ['الدخول', 'قاعدة البيانات', 'الحجز'] },
    { number: '04', title: 'الإطلاق', tasks: ['لوحة المستخدم', 'اختبار الجودة', 'النشر'] },
  ]

  return (
    <SlideFrame number={23} title="نحوّل الخطة إلى مهام" className="tasks-slide">
      <div className="tasks-composition">
        <SlideTitle eyebrow="الترتيب يقلّل إعادة العمل">نحوّل الخطة إلى مهام</SlideTitle>
        <div className="etra-layout-process task-process">
          <div className="task-stages">
            {stages.map((stage, index) => (
              <section className={`task-stage reveal reveal--${index + 1}`} key={stage.number}>
                <span>{stage.number}</span>
                <h2>{stage.title}</h2>
                <ol>{stage.tasks.map((task) => <li key={task}>{task}</li>)}</ol>
              </section>
            ))}
          </div>
          <SlideIllustration slide={23} className="task-process__visual" />
        </div>
        <p className="tasks-summary reveal reveal--5">كل مرحلة تنتهي بنتيجة قابلة للفحص قبل الانتقال لما بعدها.</p>
      </div>
    </SlideFrame>
  )
}

export function Slide24Pitch() {
  return (
    <SlideFrame number={24} title="تقدر تشرح منتجك في 30 ثانية؟" className="pitch-slide">
      <div className="etra-layout-split etra-layout-split--reverse pitch-layout">
        <SlideIllustration slide={24} className="pitch-layout__visual" />
        <div className="pitch-layout__copy">
          <SlideTitle eyebrow="اختبار الوضوح">تقدر تشرح منتجك في 30 ثانية؟</SlideTitle>
          <blockquote className="pitch-formula reveal reveal--2">
            <p>منتجي يساعد <strong>[المستخدم]</strong></p>
            <p>الذي يعاني من <strong>[المشكلة]</strong></p>
            <p>عن طريق <strong>[الحل]</strong></p>
            <p>ويركّز أولًا على <strong>[القيمة الأساسية]</strong>.</p>
          </blockquote>
          <div className="pitch-timer reveal reveal--3" aria-label="30 ثانية"><span>30</span><small>SEC</small></div>
        </div>
      </div>
    </SlideFrame>
  )
}

export function Slide25Deliverables() {
  const groups = [
    { title: 'قرار المنتج', items: ['الفكرة', 'المستخدم', 'القيمة'], icon: Target },
    { title: 'حدود النسخة', items: ['MVP', 'خارج النطاق'], icon: ShieldCheck },
    { title: 'وصف التجربة', items: ['PRD', 'User Flow'], icon: FileText },
    { title: 'جاهزية التنفيذ', items: ['خريطة الصفحات', 'خطة المهام'], icon: GitBranch },
  ]

  return (
    <SlideFrame number={25} title="وش خرجنا فيه اليوم؟" className="deliverables-slide">
      <div className="etra-layout-focus deliverables-focus">
        <div className="deliverables-focus__heading">
          <SlideTitle eyebrow="حزمة تسليم واحدة">من فكرة مبهمة… إلى خطة قابلة للبناء.</SlideTitle>
        </div>
        <SlideIllustration slide={25} className="deliverables-focus__visual" />
        <div className="deliverables-groups">
          {groups.map(({ title, items, icon: Icon }, index) => (
            <section className={`deliverable-group reveal reveal--${index + 1}`} key={title}>
              <Icon aria-hidden="true" />
              <h2>{title}</h2>
              <p>{items.join(' · ')}</p>
            </section>
          ))}
        </div>
        <p className="deliverables-summary reveal reveal--5"><Workflow aria-hidden="true" />هذه هي نقطة التسليم لليوم الثاني.</p>
      </div>
    </SlideFrame>
  )
}
