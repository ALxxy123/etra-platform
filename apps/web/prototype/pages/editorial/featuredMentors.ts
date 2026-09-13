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
    bio: "مهندس برمجيات، يعمل على بناء مواقع الويب وتطوير تطبيقات الجوال.",
    avatarUrl: "/mentors/ahmed-mubaraki.png",
  },
  {
    id: "featured-rayyan-albalawi",
    fullName: "ريان البلوي",
    bio: "مهندس شبكات، يجمع عمله بين تصميم البنية التحتية للشبكات وإدارتها وتأمينها.",
    avatarUrl: "/mentors/rayyan-albalawi.png",
  },
  {
    id: "featured-iman-albalawi",
    fullName: "إيمان البلوي",
    bio: "مصممة واجهات وتجربة مستخدم، تعمل على تصميم المنتجات الرقمية وطريقة تفاعل المستخدم معها.",
    avatarUrl: "/mentors/iman-albalawi.png",
  },
  {
    id: "featured-muath-alshanqiti",
    fullName: "معاذ الشنقيطي",
    bio: "محلل بيانات، يعمل على تحليل البيانات وإعداد التقارير ولوحات المعلومات باستخدام Python وSQL وPower BI وExcel.",
    avatarUrl: "/mentors/muath-alshanqiti.png",
  },
  {
    id: "featured-ahmed-alharbi",
    fullName: "أحمد الحربي",
    bio: "مهندس ذكاء اصطناعي، يعمل على دمج النماذج اللغوية في التطبيقات، وتطوير أنظمة الرؤية الحاسوبية وأتمتة المهام.",
    avatarUrl: "/mentors/ahmed-alharbi.png",
  },
  {
    id: "featured-hadeel-alhazmi",
    fullName: "هديل الحازمي",
    bio: "مهندسة ذكاء اصطناعي، تطوّر وكلاء برمجيين وتطبيقات تربط النماذج اللغوية بمصادر المعرفة، إلى جانب بناء الأنظمة الخلفية وأتمتة سير العمل.",
    avatarUrl: "/mentors/hadeel-alhazmi.jpeg",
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
