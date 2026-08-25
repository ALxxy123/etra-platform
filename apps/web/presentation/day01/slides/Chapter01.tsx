import { CircleUserRound, Compass, Search, Target } from "lucide-react";
import { SlideFrame } from "../../../components/presentation/SlideFrame";
import { SlideIllustration } from "../../../components/presentation/SlideIllustration";
import {
  IconDisc,
  SlideTitle,
} from "../../../components/presentation/SlidePrimitives";

export function Slide01Cover() {
  return (
    <SlideFrame number={1} title="اليوم الأول" className="etra-cover">
      <div className="etra-layout-cover">
        <div className="cover-copy">
          <p className="etra-eyebrow reveal">
            معسكر بناء المنتجات الرقمية بالذكاء الاصطناعي
          </p>
          <h1 className="reveal reveal--2" style={{ fontSize: "120px" }}>
            اليوم الأول
          </h1>
          <p className="cover-subtitle reveal reveal--3">
            من الفكرة إلى خطة منتج واضحة
          </p>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={1} priority />
        <div
          className="cover-journey reveal reveal--4"
          dir="ltr"
          aria-label="Idea to Plan"
        >
          {["IDEA", "PROBLEM", "USER", "MVP", "PRD", "PLAN"].map(
            (item, index) => (
              <span
                key={item}
                className={index === 0 || index === 5 ? "is-strong" : ""}
              >
                {item}
              </span>
            ),
          )}
        </div>
        <div className="cover-index" aria-hidden="true">
          01
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide02Goal() {
  const outcomes = [
    {
      number: "01",
      title: "وضوح الفكرة",
      copy: "نعرف المشكلة التي تستحق الحل.",
    },
    { number: "02", title: "تحديد MVP", copy: "نختار أصغر نطاق يثبت القيمة." },
    {
      number: "03",
      title: "خطة تنفيذ",
      copy: "نحوّل القرار إلى وثيقة وتدفق ومهام.",
    },
  ];

  return (
    <SlideFrame number={2} title="هدف اليوم">
      <div className="etra-layout-focus goal-focus">
        <div className="goal-focus__copy">
          <SlideTitle eyebrow="النتيجة التي نريدها">هدف اليوم</SlideTitle>
          <p className="goal-statement reveal">
            بنهاية اليوم، تتحول فكرتك إلى{" "}
            <strong>خطة منتج واضحة وقابلة للبناء.</strong>
          </p>
        </div>
        <SlideIllustration slide={2} className="goal-focus__visual" />
        <div className="goal-outcomes">
          {outcomes.map((outcome, index) => (
            <section
              className={`goal-outcome reveal reveal--${index + 2}`}
              key={outcome.number}
            >
              <span>{outcome.number}</span>
              <h2>{outcome.title}</h2>
              <p>{outcome.copy}</p>
            </section>
          ))}
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide03Question() {
  return (
    <SlideFrame number={3} title="وش بنبني أصلًا؟" className="question-slide">
      <div className="etra-layout-split">
        <div className="question-copy">
          <span className="question-mark" aria-hidden="true">
            ؟
          </span>
          <SlideTitle eyebrow="السؤال قبل الأداة">وش بنبني أصلًا؟</SlideTitle>
          <p className="question-lead reveal reveal--2">
            قبل أي Prompt، لازم نعرف المنتج الذي نريد بناءه.
          </p>
          <p
            className="question-note reveal reveal--3"
            style={{ fontSize: "27px" }}
          >
            الذكاء الاصطناعي لا يعرف منتجك… إلا إذا عرّفته أنت أولًا.
          </p>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={3} />
      </div>
    </SlideFrame>
  );
}

export function Slide04IdeaVsProduct() {
  const stages = [
    { label: "الفكرة", text: "أبغى منصة للمستشارين", icon: Compass },
    {
      label: "المشكلة",
      text: "الوصول إلى المستشار المناسب عملية مشتتة وغير منظمة.",
      icon: Search,
    },
    {
      label: "المنتج",
      text: "مكان واحد للبحث، الاختيار، والحجز.",
      icon: Target,
    },
  ];

  return (
    <SlideFrame
      number={4}
      title="الفكرة لا تساوي المنتج"
      className="idea-product"
    >
      <SlideTitle eyebrow="حوّل الفكرة إلى قرار">الفكرة ≠ المنتج</SlideTitle>
      <div className="idea-product__body">
        <div className="idea-product__flow">
          {stages.map((stage, index) => (
            <section
              className={`idea-stage reveal reveal--${index + 1}`}
              key={stage.label}
            >
              <IconDisc icon={stage.icon} />
              <div>
                <span>{stage.label}</span>
                <p>{stage.text}</p>
              </div>
            </section>
          ))}
        </div>
        <SlideIllustration slide={4} className="idea-product__visual" />
      </div>
      <blockquote className="idea-product__takeaway reveal reveal--4">
        لا تبدأ بالسؤال: <span>وش أبني؟</span>
        <br />
        ابدأ بالسؤال: <strong>وش المشكلة التي أحلها؟</strong>
      </blockquote>
    </SlideFrame>
  );
}

export function Slide05Project() {
  return (
    <SlideFrame number={5} title="المشروع التطبيقي">
      <div className="etra-layout-split etra-layout-split--reverse">
        <div className="project-copy">
          <SlideTitle eyebrow="نطبّق على منتج واحد">
            المشروع التطبيقي
          </SlideTitle>
          <h2 className="project-name reveal reveal--2">مستشارك</h2>
          <p className="project-description reveal reveal--3">
            منصة تساعد أصحاب المشاريع على العثور على المستشار المناسب، معرفة
            تخصصه ومواعيده، وحجز جلسة معه من مكان واحد.
          </p>
          <div
            className="project-value reveal reveal--4"
            style={{ fontSize: "27px" }}
          >
            <CircleUserRound aria-hidden="true" />
            <span>بحث أوضح</span>
            <span>اختيار أسرع</span>
            <span>حجز منظّم</span>
          </div>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={5} />
      </div>
    </SlideFrame>
  );
}
