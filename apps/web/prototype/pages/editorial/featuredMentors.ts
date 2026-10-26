/**
 * مرشدون معرَّفون في الواجهة — لا في الباكند.
 *
 * الأصل أن بطاقة المرشد تأتي من الخادم: حسابٌ بدور MENTOR نشره الأدمن
 * صراحةً من «ملفّات المرشدين». ذلك المسار قائم ولم يُمسّ، وهو الوجهة لكل
 * مرشد له حسابٌ على المنصة.
 *
 * هذه القائمة استثناءٌ مقصود بقرار صاحب المنصة: عرض ملفّ تعريفي — اسم
 * وصورة ونبذة — دون إنشاء حساب ولا مرور بالباكند. فحدودها ضيّقة عمداً:
 *
 *   • لا معرّف مستخدم ولا بريد ولا صلاحيات — بطاقة عرض لا هوية دخول.
 *   • الصورة أصلٌ ثابت تحت `apps/web/public/mentors/`، لا رابط خارجي.
 *   • لا ارتباط بمعسكر: البطاقة لا تدّعي أن صاحبها يقود برنامجاً بعينه.
 *
 * ولأنها لا تعرف الباكند، يلزم حارسٌ عند الدمج: لو نُشر لصاحب البطاقة
 * حسابٌ حقيقي لاحقاً وجب أن تختفي هذه لئلا يظهر وجهه مرّتين. ذلك ما
 * يفعله `landingMentors` في `LandingPage.tsx` مطابقةً بالاسم.
 */

export type FeaturedMentor = {
  /** معرّف عرضٍ محلي — ليس معرّف مستخدم في قاعدة البيانات. */
  id: string;
  fullName: string;
  bio: string;
  avatarUrl: string;
};

export const FEATURED_MENTORS: FeaturedMentor[] = [
  {
    id: "featured-ahmed-mubaraki",
    fullName: "أحمد مباركي",
    bio: "مهندس برمجيات | تطوير الويب وتطبيقات الجوال.",
    avatarUrl: "/mentors/ahmed-mubaraki.webp",
  },
  {
    id: "featured-rayyan-albalawi",
    fullName: "ريان البلوي",
    bio: "مهندس شبكات | البنية التحتية وأمن الشبكات.",
    avatarUrl: "/mentors/rayyan-albalawi.webp",
  },
  {
    id: "featured-iman-albalawi",
    fullName: "إيمان البلوي",
    bio: "مصممة UI/UX | واجهات وتجربة المستخدم.",
    avatarUrl: "/mentors/iman-albalawi.webp",
  },
  {
    id: "featured-muath-alshanqiti",
    fullName: "معاذ الشنقيطي",
    bio: "محلل بيانات | Python، SQL، Power BI، Excel.",
    avatarUrl: "/mentors/muath-alshanqiti.webp",
  },
  {
    id: "featured-ahmed-alharbi",
    fullName: "أحمد الحربي",
    bio: "مهندس ذكاء اصطناعي | LLMs، Computer Vision، Automation.",
    avatarUrl: "/mentors/ahmed-alharbi.webp",
  },
  {
    id: "featured-hadeel-alhazmi",
    fullName: "هديل الحازمي",
    bio: "مهندسة ذكاء اصطناعي | AI Agents، RAG، Python، FastAPI، n8n، Supabase.",
    avatarUrl: "/mentors/hadeel-alhazmi.webp",
  },
  {
    id: "featured-najat-alshehri",
    fullName: "نجاة الشهري",
    bio: "متخصصة في التقنية والتعليم | الروبوتات، الذكاء الاصطناعي، تطوير الويب.",
    avatarUrl: "/mentors/najat-alshehri.webp",
  },
  {
    id: "featured-raghad-aljohani",
    fullName: "رغد الجهني",
    bio: "مصممة UI/UX | تصميم المنتجات الرقمية وتجربة المستخدم، Figma، FigJam، Sketch.",
    avatarUrl: "/mentors/raghad-aljohani.webp",
  },
  {
    id: "featured-hiba-alqahtani",
    fullName: "هبه القحطاني",
    bio: "مصممة UI/UX | Figma، UX Research، Prototyping، Wireframing.",
    avatarUrl: "/mentors/hiba-alqahtani.webp",
  },
  {
    id: "featured-remas-alanazi",
    fullName: "ريماس العنزي",
    bio: "مطورة برمجيات | متخصصة في التقنيات الناشئة والعميقة.",
    avatarUrl: "/mentors/remas-alanazi.webp",
  },
];

/**
 * مطابقة الأسماء العربية تتعثّر بالهمزة: «أحمد» و«احمد» شخصٌ واحد يكتبه
 * الأدمن بصيغتين. نوحّد الألف والياء والتاء المربوطة ونطوي المسافات قبل
 * المقارنة، وإلا ظهرت البطاقتان معاً.
 */
export function normalizeMentorName(name: string): string {
  return name
    .trim()
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ً-ْ]/g, "")
    .replace(/\s+/g, " ");
}
