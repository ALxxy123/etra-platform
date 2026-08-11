export type IllustrationMotion = "float" | "drift" | "pulse" | "none";
export type IllustrationPlacement = "start" | "end" | "center" | "spot";

export type Day01Illustration = {
  slide: number;
  src: string;
  alt: string;
  motion: IllustrationMotion;
  placement: IllustrationPlacement;
};

export const day01Illustrations = [
  {
    slide: 1,
    src: "/illustrations/day-01/01-product-roadmap.svg",
    alt: "رحلة مرئية تنتقل من الفكرة إلى منتج قابل للتنفيذ",
    motion: "drift",
    placement: "end",
  },
  {
    slide: 2,
    src: "/illustrations/day-01/02-clear-goal.svg",
    alt: "هدف واضح في مركز لوحة التخطيط",
    motion: "pulse",
    placement: "start",
  },
  {
    slide: 3,
    src: "/illustrations/day-01/03-build-idea.svg",
    alt: "فريق يحول فكرة مبهمة إلى تصور واضح",
    motion: "float",
    placement: "end",
  },
  {
    slide: 4,
    src: "/illustrations/day-01/04-idea-to-product.svg",
    alt: "مراحل تحول الفكرة الأولية إلى منتج",
    motion: "drift",
    placement: "start",
  },
  {
    slide: 5,
    src: "/illustrations/day-01/05-online-consulting.svg",
    alt: "منصة تربط المستخدم بمستشار محترف",
    motion: "float",
    placement: "start",
  },
  {
    slide: 6,
    src: "/illustrations/day-01/06-problem-solving.svg",
    alt: "تحليل منظم لاكتشاف جذور المشكلة",
    motion: "pulse",
    placement: "end",
  },
  {
    slide: 7,
    src: "/illustrations/day-01/07-team-workshop.svg",
    alt: "فريق يشارك في ورشة كتابة الأفكار",
    motion: "drift",
    placement: "start",
  },
  {
    slide: 8,
    src: "/illustrations/day-01/08-target-user.svg",
    alt: "شخصية مستخدم تمثل الفئة المستهدفة",
    motion: "float",
    placement: "center",
  },
  {
    slide: 9,
    src: "/illustrations/day-01/09-value-delivery.svg",
    alt: "قيمة المنتج تنتقل بوضوح إلى المستخدم",
    motion: "drift",
    placement: "end",
  },
  {
    slide: 10,
    src: "/illustrations/day-01/10-mvp-launch.svg",
    alt: "إطلاق نسخة أولى صغيرة قابلة للاختبار",
    motion: "float",
    placement: "end",
  },
  {
    slide: 11,
    src: "/illustrations/day-01/11-focused-solution.svg",
    alt: "مقارنة بين حل واسع ونسخة مركزة",
    motion: "none",
    placement: "spot",
  },
  {
    slide: 12,
    src: "/illustrations/day-01/12-reduce-scope.svg",
    alt: "إزالة الزوائد للوصول إلى نطاق أصغر",
    motion: "drift",
    placement: "start",
  },
  {
    slide: 13,
    src: "/illustrations/day-01/13-core-features.svg",
    alt: "اختيار الخصائص الأساسية للنسخة الأولى",
    motion: "pulse",
    placement: "end",
  },
  {
    slide: 14,
    src: "/illustrations/day-01/14-decision-checklist.svg",
    alt: "قائمة تحقق تدعم قرار اختيار الخصائص",
    motion: "none",
    placement: "center",
  },
  {
    slide: 15,
    src: "/illustrations/day-01/15-ai-advisor.svg",
    alt: "تعاون الإنسان مع مساعد ذكاء اصطناعي",
    motion: "float",
    placement: "end",
  },
  {
    slide: 16,
    src: "/illustrations/day-01/16-structured-prompt.svg",
    alt: "تعليمة واضحة منظمة إلى أجزاء مترابطة",
    motion: "drift",
    placement: "start",
  },
  {
    slide: 17,
    src: "/illustrations/day-01/17-prd-document.svg",
    alt: "كتابة مستند متطلبات المنتج بشكل منظم",
    motion: "float",
    placement: "start",
  },
  {
    slide: 18,
    src: "/illustrations/day-01/18-document-structure.svg",
    alt: "أقسام وثيقة مترابطة تكوّن مواصفات كاملة",
    motion: "none",
    placement: "end",
  },
  {
    slide: 19,
    src: "/illustrations/day-01/19-user-journey.svg",
    alt: "مسار متسلسل يوضح رحلة المستخدم",
    motion: "drift",
    placement: "end",
  },
  {
    slide: 20,
    src: "/illustrations/day-01/20-site-map.svg",
    alt: "خريطة هرمية تربط صفحات المنتج",
    motion: "none",
    placement: "start",
  },
  {
    slide: 21,
    src: "/illustrations/day-01/21-connected-data.svg",
    alt: "عناصر بيانات مترابطة داخل قاعدة منظمة",
    motion: "pulse",
    placement: "spot",
  },
  {
    slide: 22,
    src: "/illustrations/day-01/22-quality-check.svg",
    alt: "فحص جودة يطابق النتيجة مع معايير القبول",
    motion: "none",
    placement: "end",
  },
  {
    slide: 23,
    src: "/illustrations/day-01/23-task-plan.svg",
    alt: "خطة مهام مرتبة تنقل الفريق إلى التنفيذ",
    motion: "drift",
    placement: "start",
  },
  {
    slide: 24,
    src: "/illustrations/day-01/24-product-pitch.svg",
    alt: "متحدث يقدم قصة المنتج بوضوح",
    motion: "float",
    placement: "start",
  },
  {
    slide: 25,
    src: "/illustrations/day-01/25-deliverables.svg",
    alt: "حزمة مخرجات منظمة وجاهزة للتسليم",
    motion: "pulse",
    placement: "center",
  },
  {
    slide: 26,
    src: "/illustrations/day-01/26-ready-to-build.svg",
    alt: "فحص نهائي يؤكد جاهزية خطة المنتج",
    motion: "none",
    placement: "center",
  },
  {
    slide: 27,
    src: "/illustrations/day-01/27-next-day.svg",
    alt: "استعداد المتدرب للواجب واليوم التالي",
    motion: "drift",
    placement: "end",
  },
  {
    slide: 28,
    src: "/illustrations/day-01/28-human-ai-future.svg",
    alt: "مستقبل منتج يصنعه الإنسان مع الذكاء الاصطناعي",
    motion: "float",
    placement: "end",
  },
] satisfies Day01Illustration[];

export function getDay01Illustration(slide: number): Day01Illustration {
  const illustration = day01Illustrations.find((item) => item.slide === slide);

  if (!illustration) {
    throw new Error(`Missing Day 01 illustration for slide ${slide}`);
  }

  return illustration;
}
