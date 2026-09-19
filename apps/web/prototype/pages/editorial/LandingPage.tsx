import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check } from "lucide-react";
import { BRAND, PILLARS } from "@etra/constants";
import {
  Testimonials,
  TestimonialsSummary,
} from "../../components/Testimonials/Testimonials";
import { type Bootcamp } from "../../lib/bootcamps";
import { newestPublishedId } from "../../lib/productCatalogue";
import { usePublicSettings } from "../../lib/publicSettings";
import { useBackendResource } from "../../lib/useBackendResource";
import { CampGridSkeleton } from "../../components/CampCard/CampCardSkeleton";
import { BootcampCatalogue } from "../bootcampScreens";
import { BootcampResourceState } from "./BootcampResourceState";
import { EditorialDerivedState } from "./EditorialDerivedState";
import { FEATURED_MENTORS, normalizeMentorName } from "./featuredMentors";
import { MentorRail, type EditorialMentor } from "./MentorRail";
import { HeroShowcase } from "./HeroShowcase";
import { NationalDayBadge } from "../../theme/NationalDayBadge";
import {
  NATIONAL_DAY_ENABLED,
  NATIONAL_DAY_CODE,
} from "../../theme/national-day";
import { ProgrammeFinder } from "./ProgrammeFinder";
import "./landing-editorial.css";

const NO_BOOTCAMPS: Bootcamp[] = [];
const isEmptyBootcamps = (rows: Bootcamp[]) => rows.length === 0;

export function uniqueMentors(bootcamps: Bootcamp[]): EditorialMentor[] {
  const mentors = new Map<string, EditorialMentor>();

  for (const bootcamp of bootcamps) {
    const mentor = bootcamp.mentor;
    if (!mentor) continue;
    // الارتباط بمعسكر منشور ليس قراراً بعرض الوجه. لا يُسرد إلا من نشره
    // الأدمن من لوحة «ملفّات المرشدين».
    if (mentor.publishedOnLanding !== true) continue;
    // المعسكر مصدرُ العثور على المرشد لا صفةٌ تُعرض عنه: البطاقة تعرّف
    // بالشخص — اسماً وصورة ونبذة — ولا تنسبه إلى برنامج بعينه.
    if (mentors.has(mentor.id)) continue;
    mentors.set(mentor.id, {
      id: mentor.id,
      fullName: mentor.fullName,
      avatarUrl: mentor.avatarUrl ?? null,
      bio: mentor.bio ?? null,
    });
  }

  return Array.from(mentors.values());
}

/**
 * مرشدو الصفحة: من عرّفتهم الواجهة، ومن نشره الأدمن من الخادم.
 *
 * الترتيب مقصود — الثابتون أوّلاً لأنهم لا يعتمدون على شبكة. والمطابقة
 * بالاسم المُوحَّد تمنع ازدواج الوجه لو صار للمعرَّف هنا حسابٌ منشور
 * لاحقاً؛ عندها تفوز نسخة الخادم لأنها هي التي يحرّرها الأدمن.
 */
export function landingMentors(bootcamps: Bootcamp[]): EditorialMentor[] {
  const fromBackend = uniqueMentors(bootcamps);
  const claimed = new Set(
    fromBackend.map((mentor) => normalizeMentorName(mentor.fullName)),
  );

  const featured = FEATURED_MENTORS.filter(
    (mentor) => !claimed.has(normalizeMentorName(mentor.fullName)),
  ).map((mentor) => ({
    id: mentor.id,
    fullName: mentor.fullName,
    avatarUrl: mentor.avatarUrl,
    bio: mentor.bio,
  }));

  return [...featured, ...fromBackend];
}

/**
 * رأس قسم واحد لكل الصفحة: العنوان ووصفه يميناً، والإجراء يساراً على سطره.
 *
 * كان لكل قسم تسمية صغيرة («المعسكرات»، «التجارب») معلّقة في طرف الإطار
 * بعيداً عن عنوانها، والعنوان نفسه ٦٨px يتوسّط فراغاً — فيبدو القسم مفكّكاً
 * ثلاث قطع. العنوان يحمل وزنه وحده.
 */
function SectionHead({
  id,
  title,
  children,
  action,
}: {
  id: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="home-head">
      <div className="home-head__text">
        <h2 id={id}>{title}</h2>
        {children ? <p>{children}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function LandingPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps",
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: "تعذّر تحميل المعسكرات. حاول مجدداً.",
  });
  /*
   * نداء التعاون في الرئيسية يخصّ المسارين معاً ووجهته `/collaborate` بلا
   * مرساة، فلا يختفي إلا حين يُغلق المساران كلاهما: ما دام أحدهما مفتوحاً
   * فالصفحة تحمل ما يستحقّ النزول إليه.
   */
  const publicSettings = usePublicSettings();
  const showCollaborateCta =
    publicSettings.loading ||
    publicSettings.settings["registration.bootcampProposalOpen"] ||
    publicSettings.settings["registration.clubPartnershipOpen"];
  const mentors = landingMentors(bootcamps.data);
  // المرشدون المعرَّفون في الواجهة لا يمرّون بالشبكة، فلا يُخفيهم تعثّر طلب
  // المعسكرات ولا انتظاره. حالة القسم تتبع مصدره الفعلي: ما دامت فيه بطاقة
  // ثابتة فهو جاهز، وإلا فهو رهن الطلب الذي يجلب مرشدي الخادم وحدهم.
  const mentorsStatus =
    FEATURED_MENTORS.length > 0 ? "success" : bootcamps.status;
  const newestId = newestPublishedId(
    bootcamps.data.map(({ course }) => ({
      id: course.id,
      createdAt: course.createdAt,
    })),
  );

  return (
    <div className="editorial-landing">
      <section className="home-hero" aria-labelledby="etra-intro-title">
        <div className="editorial-frame home-hero__grid">
          <div className="home-hero__copy">
            <NationalDayBadge />
            <h1 id="etra-intro-title" className="home-hero__title">
              اعثر على برنامجك التقني، <span>وابدأ بما يناسبك.</span>
            </h1>
            <p className="home-hero__definition">{BRAND.summary}</p>
            <ul className="home-hero__pillars" aria-label="ركائز إترا">
              {PILLARS.map((pillar) => (
                <li key={pillar.key}>{pillar.title}</li>
              ))}
            </ul>
            <div className="editorial-actions">
              <a
                className="editorial-button editorial-button--primary"
                href="#programme-finder"
              >
                ساعدني أختار
                <ArrowLeft aria-hidden size={18} strokeWidth={2} />
              </a>
              <Link
                className="editorial-button editorial-button--secondary"
                to="/store/products"
              >
                استعرض البرامج
              </Link>
            </div>
          </div>

          <div className="national-day-showcase-wrap">
            <HeroShowcase
              bootcamps={bootcamps.data}
              ready={bootcamps.status === "success"}
            />
            {NATIONAL_DAY_ENABLED ? (
              <Link className="national-day-offer" to="/store/products">
                <img
                  className="national-day-flag"
                  src="/illustrations/national-day-flag.svg"
                  alt=""
                  width={24}
                  height={16}
                />
                <span>
                  نحتفي بطموحك <strong>خصم يصل إلى 30%</strong>
                </span>
                <bdi>{NATIONAL_DAY_CODE}</bdi>
              </Link>
            ) : null}
          </div>
        </div>
      </section>

      <ProgrammeFinder
        bootcamps={bootcamps.data}
        loading={bootcamps.status === "loading"}
        error={bootcamps.error}
        onRetry={bootcamps.retry}
      />

      <section
        className="editorial-bootcamps"
        aria-labelledby="home-bootcamps-title"
      >
        <div className="editorial-frame">
          <SectionHead
            id="home-bootcamps-title"
            title="معسكرات إترا"
            action={
              <Link to="/bootcamps" className="editorial-text-link">
                كل المعسكرات
                <ArrowLeft aria-hidden size={16} strokeWidth={2} />
              </Link>
            }
          >
            {/*
              الجملة تقول ما يخرج به المتعلّم لا آلية العرض: «منشورة من
              المنصة» شأن إداري لا يعني القارئ.
            */}
            معسكرات مباشرة بمواعيد معلنة، ومسجّلة تتعلّم فيها بالوقت المناسب لك.
            اطّلع على المحتوى وطريقة التقديم في صفحة كل معسكر.
          </SectionHead>

          {/*
            نفس مسار `/bootcamps` لا نسخةٌ ثانية منه: `BootcampCatalogue`
            مكوّن مستقلّ، فاستعماله هنا يجعل الشاشتين تتحسّنان معاً.
          */}
          {bootcamps.status === "success" && bootcamps.data.length ? (
            <BootcampCatalogue bootcamps={bootcamps.data} newestId={newestId} />
          ) : bootcamps.status === "loading" ? (
            <CampGridSkeleton />
          ) : (
            <BootcampResourceState
              status={
                bootcamps.status === "success" ? "empty" : bootcamps.status
              }
              error={bootcamps.error}
              onRetry={bootcamps.retry}
            />
          )}
        </div>
      </section>

      {/*
        نداء التعاون — **شريط لا قسم**، بعد المعسكرات مباشرة: من قرأ ما يُقدَّم
        هو من يخطر له أنه يستطيع تقديم مثله. والتفصيل كلّه في `/collaborate`.
      */}
      {showCollaborateCta ? (
        <section
          className="editorial-collaborate"
          aria-labelledby="editorial-collaborate-title"
        >
          <div className="editorial-frame">
            <div className="editorial-collaborate__inner">
              <div>
                <h2 id="editorial-collaborate-title">
                  لديك معسكر تقدّمه، أو نادٍ يريد شراكة؟
                </h2>
                <p className="editorial-collaborate__copy">
                  نفتح المجال للخبراء والجهات الطلابية لصناعة تجارب وبرامج ذات
                  أثر حقيقي مع إترا.
                </p>
              </div>
              <Link
                to="/collaborate"
                className="editorial-button editorial-button--light"
              >
                تعرّف على مساري التعاون
                <ArrowLeft aria-hidden size={18} strokeWidth={2} />
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {/*
        الإرشاد التقني — إعلان ما قبل الإطلاق في لوحٍ مدمج لا قسمٍ كامل: كان
        بعنوان ٦٨px ولوح بطول ٧٠٠px لميزة لم تُطلق، فيزاحم ما يُباع فعلاً. ولا
        رابط فيه لأن لا صفحة خلفه بعد.
      */}
      <section
        className="editorial-guidance"
        aria-labelledby="editorial-guidance-title"
      >
        <div className="editorial-frame">
          <div className="editorial-guidance__card">
            <div className="editorial-guidance__intro">
              <p className="editorial-guidance__flag">قريباً</p>
              <h2 id="editorial-guidance-title">الإرشاد التقني بصورة جديدة</h2>
              <p className="editorial-guidance__lede">
                نطوّر صيغة إرشاد تساعد المتعلّم على تحديد هدفه ومراجعة عمله مع
                مرشد. موعد الإطلاق وتفاصيل الانضمام يُعلنان عند اكتمالهما.
              </p>
            </div>
            <ul className="editorial-guidance__points">
              <li>
                <Check aria-hidden size={16} strokeWidth={2.4} />
                تحديد الهدف والمستوى الحالي قبل بدء الإرشاد
              </li>
              <li>
                <Check aria-hidden size={16} strokeWidth={2.4} />
                مراجعة عملية لما يبنيه المتعلّم
              </li>
              <li>
                <Check aria-hidden size={16} strokeWidth={2.4} />
                تفاصيل المتابعة والمدة تُعلن مع الإطلاق
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section
        className="editorial-reviews"
        aria-labelledby="editorial-reviews-title"
      >
        <div className="editorial-frame">
          <SectionHead
            id="editorial-reviews-title"
            title="من تجارب سابقة مع إترا"
            action={<TestimonialsSummary />}
          >
            متعلّمون يشاركون تجربتهم في المعسكرات والإرشاد والتطبيق العملي.
          </SectionHead>
          <Testimonials />
        </div>
      </section>

      {/*
        مرشدو إترا — **القسم الختامي** للصفحة. القارئ يعرف المنصة ثم يجد
        وجوه من يقوده، والخاتمة دعوة انضمام: آخر ما يبقى في ذاكرته بابٌ
        مفتوح لا جدار.
      */}
      <section
        className="editorial-mentors"
        aria-labelledby="editorial-mentors-title"
      >
        <div className="editorial-frame">
          <SectionHead id="editorial-mentors-title" title="مرشدو إترا">
            خبراء يمارسون المهنة اليوم، ينقلون للمتعلّم معايير سوق العمل وأدواته
            كما هي، ويجهّزونه لفرصته الأولى بمشروع يثبت جاهزيته.
          </SectionHead>
          <EditorialDerivedState
            status={mentorsStatus}
            subject="mentors"
            error={bootcamps.error}
            onRetry={bootcamps.retry}
            hasContent={mentors.length > 0}
            emptyCopy="لا توجد ملفّات مرشدين منشورة حالياً."
          >
            <MentorRail mentors={mentors} />
          </EditorialDerivedState>

          {/* الدعوة الختامية — خارج حالات التحميل: باب الانضمام مفتوح دائماً. */}
          <div className="editorial-mentors__cta">
            <div>
              <p className="editorial-mentors__cta-title">كن أحد مرشدي إترا</p>
              <p className="editorial-mentors__cta-copy">
                خبرتك العملية هي أقصر طريق يختصره من يبدأ اليوم. قدّم ملفّك،
                وشارك في تجهيز الجيل القادم من المتخصصين.
              </p>
            </div>
            <Link to="/mentor-join" className="editorial-mentors__cta-link">
              قدّم ملفّك
              <ArrowLeft aria-hidden size={18} strokeWidth={2} />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
