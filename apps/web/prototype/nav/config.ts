import type { ComponentType } from "react";
import {
  Radio,
  Video,
  Award,
  BadgeCheck,
  Bell,
  BellRing,
  CalendarDays,
  Compass,
  Clapperboard,
  FileText,
  Filter,
  Gauge,
  Gift,
  GraduationCap,
  Headset,
  Home,
  LifeBuoy,
  Lightbulb,
  Link2,
  ListChecks,
  ClipboardCheck,
  Map,
  Medal,
  Mail,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Network,
  NotebookPen,
  ReceiptText,
  Rocket,
  Route,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Tags,
  TrendingUp,
  Trophy,
  Upload,
  PenSquare,
  UserRound,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";

export type NavIcon = ComponentType<{
  size?: number;
  strokeWidth?: number;
  "aria-hidden"?: boolean;
}>;

/**
 * `feature`: عنصر يتبع ميزة خلف مفتاح إيقاف — يُخفى حين تكون مطفأة
 * (`filterNavByFeatures`). الإخفاء عرضٌ فقط؛ الحارس الحقيقي في الخادم.
 */
export type NavFeature = "guidance" | "networkLabs" | "networkStudio" | "guidanceLabs" | "studentWallet" | "adminWallet" | "liveRooms";

export type NavItem = { to: string; label: string; icon: NavIcon; feature?: NavFeature };

export type NavGroup = { title: string; items: NavItem[] };

export const STUDENT_NAV_GROUPS: NavGroup[] = [
  {
    title: "التعلّم",
    items: [
      { to: "/student", label: "الرئيسية", icon: Home },
      // «دوراتي» حُذفت مع حذف الدورات — «معسكراتي» هي كل ما اشتراه الطالب،
      // مباشراً كان أو مسجّلاً.
      { to: "/student/bootcamps", label: "معسكراتي", icon: CalendarDays },
      // اللابات المجانية تتبع إتاحة الإرشاد للحساب (منح أو اشتراك أو مسار مفتوح).
      // لابات Cisco تظهر لمن عنده لاب منشور في معسكر أو مسار مسجّل فيه.
      { to: "/student/network-labs", label: "مختبر Cisco للشبكات", icon: Network, feature: "networkLabs" },
      { to: "/student/network-labs/simulator", label: "محاكي الشبكات", icon: Route, feature: "guidance" },
      { to: "/student/guidance/labs", label: "مختبراتي", icon: Compass, feature: "guidance" },
      { to: "/student/invoices", label: "فواتيري", icon: ReceiptText },
      { to: "/student/wallet", label: "محفظتي", icon: Wallet, feature: "studentWallet" },
      // «إرشاد إترا» منتج مستقل — يختفي والمفتاح مطفأ.
      { to: "/student/guidance", label: "إرشادي", icon: Compass, feature: "guidance" },
      // عاد بعد أن صار للمرشد منشئ واجبات (`/mentor/assignments`) واختبارات،
      // وصارت الشاشة تقرأ مهام المعسكرات نفسها (`/assignments/my-work`) لا
      // التسليمات وحدها — فتمتلئ بما لم يبدأه الطالب بعد.
      { to: "/student/assignments", label: "الواجبات والاختبارات", icon: NotebookPen },
      { to: "/student/progress-map", label: "خريطة التقدم", icon: Route },
    ],
  },
  {
    title: "المخرجات",
    items: [
      { to: "/student/certificates", label: "الشهادات", icon: GraduationCap },
      { to: "/student/achievements", label: "إنجازاتي", icon: Trophy },
      { to: "/student/portfolio", label: "ملف الإنجاز", icon: FileText },
      { to: "/student/seat-orders", label: "طلبات المقاعد", icon: Users },
      { to: "/student/learning-activity", label: "نشاط التعلّم", icon: CalendarDays },
      // مدخل مستقلّ: التوثيق فعل يُطلب مرّة ويُجدَّد سنوياً، وإخفاؤه داخل
      // الملف الشخصي كان سيعني خصماً لا يعرف أحد كيف يفعّله.
      { to: "/student/verification", label: "التوثيق الطلابي", icon: BadgeCheck },
    ],
  },
  {
    title: "الجلسات والمجتمع",
    items: [
      {
        to: "/student/live-sessions",
        label: "الجلسات المباشرة",
        icon: CalendarDays,
      },
      { to: "/student/community", label: "المجتمع", icon: MessagesSquare },
      { to: "/student/chat", label: "المحادثات", icon: MessageCircle },
    ],
  },
  {
    // برنامج السفراء مفتوح لكل طالب: من لم يُقبل يرى طلب الانضمام وحالته.
    title: "برنامج السفراء",
    items: [{ to: "/student/ambassador", label: "سفير إترا", icon: Megaphone }],
  },
  {
    title: "الحساب",
    items: [
      { to: "/student/notifications", label: "الإشعارات", icon: Bell },
      { to: "/student/email-preferences", label: "تفضيلات البريد", icon: Send },
      { to: "/student/support", label: "الدعم الفني", icon: LifeBuoy },
      { to: "/student/profile", label: "الملف الشخصي", icon: UserRound },
    ],
  },
];

export const MENTOR_NAV_GROUPS: NavGroup[] = [
  {
    title: "التوجيه",
    items: [
      { to: "/mentor", label: "الرئيسية", icon: Home },
      { to: "/mentor/network-labs", label: "لابات Cisco ونتائج الطلاب", icon: Network, feature: "networkLabs" },
      { to: "/mentor/guidance/network-labs", label: "تعديل اللابات وإضافتها", icon: Route, feature: "networkStudio" },
      { to: "/mentor/guidance/labs", label: "لابات الإرشاد وتسليماتها", icon: Compass, feature: "guidanceLabs" },
      { to: "/mentor/students", label: "طلابي", icon: Users },
      { to: "/mentor/messages", label: "مراسلة طلابي", icon: Mail },
      { to: "/mentor/chat", label: "المحادثات", icon: MessageCircle },
    ],
  },
  {
    // «إرشاد إترا» — يختفي والإرشاد غير متاح.
    title: "إرشاد إترا",
    items: [
      { to: "/mentor/guidance", label: "لوحة الإرشاد", icon: Gauge, feature: "guidance" },
      { to: "/mentor/guidance/students", label: "طلابي في الإرشاد", icon: Compass, feature: "guidance" },
      { to: "/mentor/guidance/content", label: "محتوى مساراتي", icon: ListChecks, feature: "guidance" },
      { to: "/mentor/guidance/sessions", label: "جلسات الإرشاد", icon: CalendarDays, feature: "guidance" },
      { to: "/mentor/guidance/reviews", label: "مراجعات الإرشاد", icon: ListChecks, feature: "guidance" },
      { to: "/mentor/guidance/inquiries", label: "أسئلة الطلاب", icon: MessagesSquare, feature: "guidance" },
      { to: "/mentor/guidance/risk", label: "طلاب يحتاجون متابعة", icon: LifeBuoy, feature: "guidance" },
      {
        to: "/mentor/guidance/intro",
        label: "الجلسات التعريفية",
        icon: CalendarDays,
        feature: "guidance",
      },
    ],
  },
  {
    title: "المحتوى والتقييم",
    items: [
      { to: "/mentor/content", label: "إدارة المحتوى", icon: Upload },
      { to: "/mentor/blog", label: "مدونتي", icon: PenSquare },
      { to: "/mentor/quizzes", label: "منشئ الاختبارات", icon: ListChecks },
      { to: "/mentor/assignments", label: "الواجبات والمشاريع", icon: NotebookPen },
    ],
  },
  {
    title: "الجلسات",
    items: [
      { to: "/mentor/sessions", label: "الجلسات", icon: CalendarDays },
      { to: "/mentor/bootcamps", label: "جداول معسكراتي", icon: Route },
      { to: "/mentor/session-notes", label: "ملاحظات الجلسة", icon: FileText },
    ],
  },
  {
    title: "الحساب والأرباح",
    items: [
      // أُخفيت «الشهادات»: جسم الصفحة جملة ثابتة واحدة بلا أي نداء للباكند
      // ولا إجراء — لا تتغيّر مهما كانت البيانات.
      // **شرط الإعادة:** قدرة فعلية للمرشد على الشهادات.
      // «محفظتي» هنا لا تحت «الجلسات»: هي رصيد المرشد وسحوباته.
      { to: "/mentor/earnings", label: "أرباحي", icon: TrendingUp },
      { to: "/mentor/wallet", label: "محفظتي", icon: Wallet },
      { to: "/mentor/ambassador", label: "سفير إترا", icon: Megaphone },
      { to: "/mentor/notifications", label: "الإشعارات", icon: Bell },
      { to: "/mentor/profile", label: "الملف الشخصي", icon: UserRound },
    ],
  },
];

export const AMBASSADOR_NAV_GROUPS: NavGroup[] = [
  {
    title: "النشاط",
    items: [
      { to: "/ambassador", label: "الرئيسية", icon: Home },
      { to: "/ambassador/links", label: "روابطي", icon: Link2 },
    ],
  },
  {
    title: "العمولات",
    items: [
      { to: "/ambassador/earnings", label: "العمولات والصرف", icon: Wallet },
      { to: "/ambassador/discount", label: "خصمي الحصري", icon: Gift },
      { to: "/ambassador/profile", label: "بيانات الصرف", icon: UserRound },
    ],
  },
  {
    title: "المجتمع والتواصل",
    items: [
      { to: "/ambassador/community", label: "مجتمع السفراء", icon: MessagesSquare },
      { to: "/ambassador/contact", label: "تواصل مع الإدارة", icon: Headset },
      { to: "/ambassador/notifications", label: "الإشعارات", icon: Bell },
    ],
  },
];

export const ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    title: "نظرة عامة",
    items: [
      { to: "/admin", label: "الرئيسية", icon: Home },
      { to: "/admin/reports", label: "التقارير", icon: FileText },
      { to: "/admin/notifications", label: "الإشعارات", icon: Bell },
    ],
  },
  {
    title: "المالية",
    items: [
      { to: "/admin/finance/mentors", label: "مستحقات المرشدين", icon: Users },
      { to: "/admin/wallet", label: "محافظ الطلاب", icon: Wallet, feature: "adminWallet" },
      { to: "/admin/manual-payment", label: "تسجيل تحويل بنكي", icon: ReceiptText },
      { to: "/admin/transactions", label: "المعاملات", icon: ReceiptText },
      // أُخفيت «المدفوعات»: الشاشة تعتمد وتدفع وترفض صفوفاً لا يستطيع أحد
      // إنشاءها — `POST /ambassadors/admin/payouts` بلا مستهلك، ولا واجهة
      // لاعتماد الإحالات فتبقى `PENDING` أبداً.
      // **شرط الإعادة:** نموذج إنشاء دفعة + إجراءا اعتماد/إلغاء الإحالة.
      { to: "/admin/coupons", label: "الكوبونات", icon: Tags },
      { to: "/admin/access-grants", label: "المقاعد الممنوحة", icon: Award },
    ],
  },
  {
    title: "المستخدمون والدعم",
    items: [
      { to: "/admin/users", label: "المستخدمون", icon: Users },
      { to: "/admin/mail", label: "بريد اترا", icon: Mail },
      {
        to: "/admin/mentor-requests",
        label: "طلبات انضمام إرشاد",
        icon: UserPlus,
      },
      {
        to: "/admin/student-verification",
        label: "التوثيق الطلابي",
        icon: BadgeCheck,
      },
      {
        to: "/admin/community",
        label: "المجتمع والإشراف",
        icon: MessagesSquare,
      },
      // كانت شاشة موصولة بـ`GET/PUT /moderation/admin/banned-words` وبلا مدخل،
      // فلا يبلغها المشرف إلا بكتابة العنوان.
      { to: "/admin/word-filters", label: "مرشّح الكلمات", icon: Filter },
      { to: "/admin/chat", label: "مراقبة المحادثات", icon: MessageCircle },
      { to: "/admin/support", label: "تذاكر الدعم", icon: LifeBuoy },
      { to: "/admin/suggestions", label: "اقتراحات الزوّار", icon: Lightbulb },
    ],
  },
  {
    title: "البث المباشر",
    items: [
      { to: "/admin/live", label: "إدارة البث والاجتماعات", icon: Radio, feature: "liveRooms" },
      { to: "/admin/meetings", label: "الاجتماعات والغرف", icon: Video, feature: "liveRooms" },
    ],
  },
  {
    title: "المحتوى",
    items: [
      { to: "/admin/tracks", label: "إدارة المسارات", icon: Map },
      { to: "/admin/bootcamps", label: "إدارة المعسكرات", icon: Rocket },
      { to: "/admin/network-labs", label: "لابات Cisco وصلاحياتها", icon: Network },
      { to: "/admin/bootcamps/enrollments", label: "مسجّلو المعسكرات", icon: Users },
      { to: "/admin/bootcamps/performance", label: "أداء المعسكرات", icon: Gauge },
      { to: "/admin/categories", label: "التصنيفات", icon: Tags },
      { to: "/admin/blog", label: "إدارة المدونة", icon: NotebookPen },
      { to: "/admin/comments", label: "التعليقات", icon: MessageCircle },
      {
        to: "/admin/lesson-videos",
        label: "مقاطع بانتظار المراجعة",
        icon: Clapperboard,
      },
      { to: "/admin/submissions", label: "التسليمات والتقييمات", icon: ClipboardCheck },
      { to: "/admin/certificates", label: "الشهادات", icon: Award },
      { to: "/admin/bootcamp-feedback", label: "آراء المعسكرات", icon: MessagesSquare },
      { to: "/admin/alumni-projects", label: "مشاريع الخريجين", icon: GraduationCap },
      { to: "/admin/badges", label: "الأوسمة", icon: Medal },
      // البرنامج كاملاً؛ إحالات الاشتراكات القديمة رابطٌ من داخله.
      { to: "/admin/ambassadors", label: "برنامج السفراء", icon: Share2 },
    ],
  },
  {
    // «إرشاد إترا» منتج مستقل عن المعسكرات — مجموعتاه منفصلتان وتختفيان
    // والإرشاد غير متاح. التجهيز بترتيب خطوات «ابدأ هنا» في لوحة الإرشاد.
    title: "إرشاد إترا: التجهيز",
    items: [
      { to: "/admin/guidance/overview", label: "ابدأ هنا ولوحة الإرشاد", icon: Gauge, feature: "guidance" },
      { to: "/admin/guidance", label: "المسارات والمحتوى", icon: Map, feature: "guidance" },
      { to: "/admin/guidance/packages", label: "الباقات والأسعار", icon: Wallet, feature: "guidance" },
      { to: "/admin/guidance/mentors", label: "المرشدون", icon: Users, feature: "guidance" },
      { to: "/admin/guidance/access", label: "الوصول الخاص والإطلاق", icon: BadgeCheck, feature: "guidance" },
      { to: "/admin/guidance/questions", label: "أسئلة التقييم", icon: ListChecks, feature: "guidance" },
      { to: "/admin/guidance/labs", label: "استوديو اللابات", icon: Compass, feature: "guidance" },
      { to: "/admin/guidance/network-labs", label: "محاكي شبكات الإرشاد", icon: Route, feature: "guidance" },
    ],
  },
  {
    title: "إرشاد إترا: التشغيل اليومي",
    items: [
      { to: "/admin/guidance/matching", label: "تعيين المرشدين للطلاب", icon: UserPlus, feature: "guidance" },
      { to: "/admin/guidance/intro", label: "الجلسات التعريفية", icon: UserRound, feature: "guidance" },
      { to: "/admin/guidance/sessions", label: "جلسات الإرشاد", icon: CalendarDays, feature: "guidance" },
      { to: "/admin/guidance/inquiries", label: "أسئلة الطلاب", icon: MessagesSquare, feature: "guidance" },
      { to: "/admin/guidance/risk", label: "طلاب يحتاجون متابعة", icon: LifeBuoy, feature: "guidance" },
      { to: "/admin/guidance/subscription-requests", label: "طلبات التجميد والاسترداد", icon: ReceiptText, feature: "guidance" },
      { to: "/admin/guidance/appeals", label: "اعتراضات التقييم", icon: NotebookPen, feature: "guidance" },
      { to: "/admin/guidance/certificates", label: "الشهادات", icon: Medal, feature: "guidance" },
    ],
  },
  {
    title: "التواصل والإعدادات",
    items: [
      { to: "/admin/email", label: "البث البريدي", icon: Send },
      { to: "/admin/lifecycle", label: "رسائل رحلة المتعلّم", icon: Bell },
      { to: "/admin/announcements", label: "الإعلانات", icon: Megaphone },
      { to: "/admin/send-notification", label: "إرسال إشعار", icon: BellRing },
      { to: "/admin/settings", label: "إعدادات المنصة", icon: Settings },
      { to: "/admin/profile", label: "ملفي الشخصي", icon: UserRound },
      { to: "/admin/security", label: "أمان الحساب", icon: ShieldCheck },
    ],
  },
];

/** يُسقط عناصر الميزات المطفأة، ثم المجموعات التي فرغت. */
export function filterNavByFeatures(
  groups: NavGroup[],
  enabled: Partial<Record<NavFeature, boolean>>,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!item.feature) return true;
        // Authoring access may be cached when the global switch is turned off.
        // Lab links require both the product switch and their assigned access.
        if (item.feature === "networkStudio" || item.feature === "guidanceLabs") {
          return enabled.guidance === true && enabled[item.feature] === true;
        }
        return enabled[item.feature] === true;
      }),
    }))
    .filter((group) => group.items.length > 0);
}

function flatten(groups: NavGroup[]): NavItem[] {
  return groups.flatMap((group) => group.items);
}

/**
 * قائمة قسم المالية — قصيرة عمداً.
 *
 * المحاسب لا يملك بقية شاشات الأدمن، وعرضُها عليه كان سيعني قائمةً أكثرها
 * روابط تنتهي بـ٤٠٣.
 */
export const FINANCE_NAV_GROUPS: NavGroup[] = [
  {
    title: "المالية",
    items: [
      { to: "/finance/access-grants", label: "دفتر المنح", icon: Award },
      { to: "/finance", label: "المدفوعات", icon: Wallet },
      { to: "/finance/mentors", label: "مستحقات المرشدين", icon: Users },
      {
        to: "/finance/manual-payment",
        label: "تسجيل تحويل بنكي",
        icon: ReceiptText,
      },
      { to: "/finance/security", label: "أمان الحساب", icon: ShieldCheck },
    ],
  },
];

const GROUPS_BY_PREFIX: Array<{ prefix: string; groups: NavGroup[] }> = [
  { prefix: "/student", groups: STUDENT_NAV_GROUPS },
  { prefix: "/mentor", groups: MENTOR_NAV_GROUPS },
  { prefix: "/ambassador", groups: AMBASSADOR_NAV_GROUPS },
  { prefix: "/admin", groups: ADMIN_NAV_GROUPS },
  { prefix: "/finance", groups: FINANCE_NAV_GROUPS },
];

export function navGroupsForPath(pathname: string): NavGroup[] {
  const match = [...GROUPS_BY_PREFIX]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find((entry) => pathname.startsWith(entry.prefix));
  return match ? match.groups : STUDENT_NAV_GROUPS;
}

export function navForPath(pathname: string): NavItem[] {
  return flatten(navGroupsForPath(pathname));
}
