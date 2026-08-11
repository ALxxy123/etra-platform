import { ArrowDown, CircleUserRound, Clock3, Compass } from "lucide-react";
import { SlideFrame } from "../../../components/presentation/SlideFrame";
import { SlideIllustration } from "../../../components/presentation/SlideIllustration";
import {
  IconDisc,
  SlideTitle,
} from "../../../components/presentation/SlidePrimitives";

export function Slide06Problem() {
  const questions = [
    {
      number: "01",
      text: "ليش المستخدم يحتاج هذا المنتج؟",
      icon: CircleUserRound,
    },
    { number: "02", text: "وش يسوي حاليًا بدوننا؟", icon: Compass },
    {
      number: "03",
      text: "وش الشيء البطيء أو المزعج أو المكلف؟",
      icon: Clock3,
    },
  ];

  return (
    <SlideFrame
      number={6}
      title="ما المشكلة التي نحلها؟"
      className="problem-slide"
    >
      <div className="etra-layout-split">
        <div>
          <SlideTitle eyebrow="التشخيص قبل الحل">
            ما المشكلة التي نحلها؟
          </SlideTitle>
          <div className="idea-product__flow">
            {questions.map(({ number, text, icon: Icon }, index) => (
              <section
                className={`idea-stage reveal reveal--${index + 1}`}
                key={number}
              >
                <IconDisc icon={Icon} />
                <div>
                  <span>{number}</span>
                  <p>{text}</p>
                </div>
              </section>
            ))}
          </div>
          <div
            className="problem-statement reveal reveal--4"
            style={{ position: "relative", marginTop: "28px" }}
          >
            <span>Problem Statement</span>
            <p>
              أصحاب المشاريع يواجهون صعوبة في الوصول إلى المستشار المناسب ومعرفة
              مواعيده والتنسيق معه بطريقة منظمة.
            </p>
          </div>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={6} />
      </div>
    </SlideFrame>
  );
}

export function Slide07Exercise() {
  const prompts = [
    { number: "01", title: "فكرتي", copy: "ما المنتج الذي أفكر في بنائه؟" },
    {
      number: "02",
      title: "المشكلة",
      copy: "ما الألم الحقيقي الذي يواجهه المستخدم؟",
    },
    { number: "03", title: "الحل", copy: "كيف أوصل المستخدم إلى نتيجة أفضل؟" },
  ];

  return (
    <SlideFrame number={7} title="دورك الآن" className="exercise-slide">
      <div className="etra-layout-split etra-layout-split--reverse">
        <div>
          <SlideTitle eyebrow="تمرين سريع">دورك الآن</SlideTitle>
          <p className="project-description reveal reveal--2">
            ثلاث دقائق لتحويل الفكرة إلى جملة يمكن اختبارها.
          </p>
          <div className="idea-product__flow">
            {prompts.map((prompt, index) => (
              <section
                className={`idea-stage reveal reveal--${index + 2}`}
                key={prompt.number}
              >
                <span className="problem-question__number">
                  {prompt.number}
                </span>
                <div>
                  <span>{prompt.title}</span>
                  <p>{prompt.copy}</p>
                </div>
              </section>
            ))}
          </div>
        </div>
        <div aria-hidden="true" />
        <SlideIllustration slide={7} />
      </div>
    </SlideFrame>
  );
}

export function Slide08TargetUser() {
  return (
    <SlideFrame number={8} title="من هو المستخدم؟" className="persona-slide">
      <div className="etra-layout-focus">
        <div>
          <SlideTitle eyebrow="لا تصمم للجميع">من هو المستخدم؟</SlideTitle>
          <p className="persona-quote reveal reveal--2">
            إذا كان منتجك للجميع…{" "}
            <strong>فأنت غالبًا لم تحدد مستخدمك بعد.</strong>
          </p>
          <div
            className="persona-core reveal reveal--3"
            style={{ position: "absolute", top: "560px" }}
          >
            <CircleUserRound aria-hidden="true" />
            <span>المستخدم الأساسي</span>
            <h2>صاحب مشروع صغير أو ناشئ يريد قرارًا أوضح وحجزًا مباشرًا.</h2>
          </div>
        </div>
        <SlideIllustration slide={8} />
      </div>
    </SlideFrame>
  );
}

export function Slide09Value() {
  const steps = [
    { label: "المشكلة", value: "بحث مشتت وتنسيق يدوي" },
    { label: "القيمة", value: "الوصول إلى المستشار المناسب" },
    { label: "النتيجة", value: "اختيار وحجز بثقة" },
  ];

  return (
    <SlideFrame number={9} title="ليش المستخدم يختارك؟" className="value-slide">
      <SlideTitle eyebrow="القيمة في مسار واحد">
        ليش المستخدم يختارك؟
      </SlideTitle>
      <div className="etra-layout-process value-formula">
        {steps.map((step, index) => (
          <section
            className={`value-step reveal reveal--${index + 1}`}
            key={step.label}
          >
            <span>{step.label}</span>
            <strong>{step.value}</strong>
            {index < steps.length - 1 ? <ArrowDown aria-hidden="true" /> : null}
          </section>
        ))}
        <div aria-hidden="true" />
        <SlideIllustration slide={9} />
      </div>
      <p className="value-sentence reveal reveal--4">
        نساعد أصحاب المشاريع على الوصول إلى المستشار المناسب وحجز جلسة معه،
        <strong> بدون البحث والتنسيق اليدوي.</strong>
      </p>
    </SlideFrame>
  );
}
