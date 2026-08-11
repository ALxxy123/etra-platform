import { Check, X } from "lucide-react";
import { SlideFrame } from "../../../components/presentation/SlideFrame";
import { SlideIllustration } from "../../../components/presentation/SlideIllustration";
import { SlideTitle } from "../../../components/presentation/SlidePrimitives";

export function Slide10Mvp() {
  return (
    <SlideFrame number={10} title="MVP" className="mvp-hero">
      <div className="etra-layout-cover">
        <div>
          <SlideTitle eyebrow="أول إطلاق يتعلم منه الفريق">MVP</SlideTitle>
          <p className="project-description reveal reveal--2">
            أصغر نسخة تحقق <strong>القيمة الأساسية</strong> ويمكن تجربتها مع
            مستخدم حقيقي.
          </p>
          <p className="value-sentence reveal reveal--3">
            الهدف ليس تصغير الجودة؛ بل إطلاق نطاق مركز يجيب عن أهم سؤال.
          </p>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={10} priority />
      </div>
    </SlideFrame>
  );
}

export function Slide11MvpMeaning() {
  const fullSolution = [
    "عشرات الخصائص",
    "وقت أطول قبل التجربة",
    "افتراضات أكثر بلا دليل",
  ];
  const focusedVersion = [
    "نطاق أصغر",
    "قيمة أساسية تعمل",
    "قابل للتجربة والتطوير",
  ];

  return (
    <SlideFrame number={11} title="ما هو الـMVP؟" className="mvp-meaning">
      <div className="mvp-comparison">
        <SlideTitle eyebrow="اختصار واعٍ، لا اختصار جودة">
          الـMVP بوضوح
        </SlideTitle>
        <div className="etra-layout-compare mvp-comparison__body">
          <section className="mvp-comparison__side reveal reveal--2">
            <header>
              <X aria-hidden="true" />
              <h2>الحل الكامل</h2>
            </header>
            <ul>
              {fullSolution.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
          <SlideIllustration slide={11} className="mvp-comparison__visual" />
          <section className="mvp-comparison__side mvp-comparison__side--focused reveal reveal--3">
            <header>
              <Check aria-hidden="true" />
              <h2>النسخة المركزة</h2>
            </header>
            <ul>
              {focusedVersion.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        </div>
        <p className="mvp-comparison__summary reveal reveal--4">
          نصغّر النطاق… ونحافظ على القيمة.
        </p>
      </div>
    </SlideFrame>
  );
}

export function Slide12Scope() {
  const removals = [
    {
      number: "01",
      title: "نؤجل الإضافات",
      copy: "الدفع والتقييم والمحادثات ليست مطلوبة للاختبار الأول.",
    },
    {
      number: "02",
      title: "نزيل التعقيد",
      copy: "لا اشتراكات أو كوبونات أو مطابقة ذكية الآن.",
    },
    {
      number: "03",
      title: "نثبت التدفق",
      copy: "استعراض ← اختيار ← موعد ← حجز.",
    },
  ];

  return (
    <SlideFrame
      number={12}
      title="نختصر النطاق، لا القيمة"
      className="scope-slide"
    >
      <SlideTitle eyebrow="ثلاثة قرارات صريحة">
        نختصر النطاق، لا القيمة
      </SlideTitle>
      <div className="etra-layout-process idea-product__flow">
        <div aria-hidden="true" />
        {removals.map((removal, index) => (
          <section
            className={`idea-stage reveal reveal--${index + 2}`}
            key={removal.number}
          >
            <span className="problem-question__number">{removal.number}</span>
            <div>
              <span>{removal.title}</span>
              <p>{removal.copy}</p>
            </div>
          </section>
        ))}
        <SlideIllustration slide={12} />
      </div>
    </SlideFrame>
  );
}

export function Slide13Priorities() {
  const essential = [
    "تسجيل المستخدم",
    "قائمة المستشارين",
    "تفاصيل المستشار",
    "اختيار الموعد والحجز",
    "حجوزاتي",
  ];

  return (
    <SlideFrame
      number={13}
      title="ما الذي يدخل النسخة الأولى؟"
      className="priority-slide"
    >
      <div className="etra-layout-split">
        <div>
          <SlideTitle eyebrow="الأولوية قرار">
            ما الذي يدخل النسخة الأولى؟
          </SlideTitle>
          <p className="project-description reveal reveal--2">
            نختار فقط الخصائص التي تكمل رحلة المستخدم وتثبت القيمة الأساسية.
          </p>
          <section
            className="mvp-side mvp-side--is reveal reveal--3"
            style={{ marginTop: "36px" }}
          >
            <header>
              <Check aria-hidden="true" />
              <h2>ضروري الآن</h2>
            </header>
            <ul>
              {essential.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={13} />
      </div>
    </SlideFrame>
  );
}

export function Slide14EtraMvpRule() {
  const questions = [
    "هل المنتج يحقق القيمة بدون هذه الخاصية؟",
    "هل نحتاجها فعلًا لاختبار الفكرة؟",
    "هل ستضيف تعقيدًا أكبر من قيمتها الآن؟",
  ];

  return (
    <SlideFrame
      number={14}
      title="قاعدة ETRA للـMVP"
      className="etra-rule-slide"
    >
      <div className="etra-layout-focus decision-focus">
        <div className="decision-focus__copy">
          <SlideTitle eyebrow="ثلاثة أسئلة قبل إضافة أي Feature">
            قاعدة ETRA للـMVP
          </SlideTitle>
          <div className="decision-list">
            {questions.map((question, index) => (
              <section
                className={`decision-item reveal reveal--${index + 2}`}
                key={question}
              >
                <Check aria-hidden="true" />
                <p>{question}</p>
              </section>
            ))}
          </div>
          <p className="decision-footer reveal reveal--4">
            إذا لم تختبر القيمة… فهي ليست أولوية الآن.
          </p>
        </div>
        <SlideIllustration slide={14} className="decision-focus__visual" />
      </div>
    </SlideFrame>
  );
}
