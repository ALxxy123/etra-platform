import { Link } from "react-router-dom";
import { Logo3D } from "../../components/Logo3D/Logo3D";
import { PartnerStrip, usePartnerShowcase } from "../../components/PartnerStrip/PartnerStrip";
import { Testimonials } from "../../components/Testimonials/Testimonials";
import { type Bootcamp } from "../../lib/bootcamps";
import { newestPublishedId } from "../../lib/productCatalogue";
import { useBackendResource } from "../../lib/useBackendResource";
import { CampGridSkeleton } from "../../components/CampCard/CampCardSkeleton";
import { BootcampCatalogue } from "../bootcampScreens";
import { BootcampResourceState } from "./BootcampResourceState";
import { EditorialDerivedState } from "./EditorialDerivedState";
import { FEATURED_MENTORS, normalizeMentorName } from "./featuredMentors";
import { MentorRail, type EditorialMentor } from "./MentorRail";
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

export function LandingPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps",
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: "تعذّر تحميل المعسكرات. حاول مجدداً.",
  });
  const mentors = landingMentors(bootcamps.data);
  const partners = usePartnerShowcase();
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
      <section className="editorial-intro" aria-labelledby="etra-intro-title">
        <div className="editorial-intro__grid editorial-frame">
          <div className="editorial-intro__copy">
            {/* تسميات `editorial-index` تصنيفية لا رقمية: كان الترقيم يعرض
                ٠١ ثم ٠٢ ثم ٠٥ ثم ٠٦ ثم ٠٨ بعد حذف أقسام ولم يُعَد ترتيبه،
                فتظهر فجوات في تخطيط مرقَّم عمداً. والعنصر يبقى لأنه العمود
                الأول في شبكة `editorial-section-head`. */}
            <p className="editorial-index">عن إترا</p>
            <p className="editorial-intro__eyebrow">
              منصة سعودية للتعلّم التقني
            </p>
            <h1 id="etra-intro-title" className="editorial-intro__title">
              ستّ طرق لتتعلّم التقنية، ومسار واحد يجمعها.
            </h1>
            {/* العدد في العنوان يعدّ ما تسمّيه الجملة تحته، فلا يقرأ الزائر
                رقماً ثم يحصي غيره. */}
            <p className="editorial-intro__definition">
              معسكرات مباشرة، ومعسكرات مسجّلة تبدأها الآن، وورش مركّزة، وجلسات
              إرشاد، وملخّصات «إترا Bit»، وشهادة موثّقة ومجتمع يرافقك بعدها.
              تختار ما يناسب وقتك ومستواك، ويبقى تقدّمك كلّه في لوحة واحدة.
            </p>
            <div className="editorial-actions">
              <Link
                className="editorial-button editorial-button--primary"
                to="/store/products"
              >
                استعرض البرامج
              </Link>
              <Link
                className="editorial-button editorial-button--secondary"
                to="/about"
              >
                عن إترا
              </Link>
            </div>
          </div>

          {/*
            الشعار مجسَّماً بدل الإنفوجرافيك: متجهّه فيبقى حادّاً في كل مقاس،
            وببضعة كيلوبايت بدل صورة تُحمَّل — فلم يعد للهيرو عنصر LCP ثقيل.
          */}
          <div className="editorial-intro__media">
            <Logo3D />
          </div>
        </div>
      </section>

      <section
        className="editorial-bootcamps"
        aria-labelledby="home-bootcamps-title"
      >
        <div className="editorial-frame editorial-section-head">
          <p className="editorial-index">المعسكرات</p>
          <div>
            <h2 id="home-bootcamps-title">معسكرات إترا</h2>
            {/*
              الجملة السابقة («دفعات مباشرة بمواعيد ومقاعد منشورة من المنصة»)
              كانت تصف آلية العرض لا قيمة المعسكر: «منشورة من المنصة» شأن
              إداري لا يعني القارئ، و«دفعات» لفظ إداريّ آخر. والجملة هنا
              تقول ما يخرج به: مهارة مطبَّقة ومشروع مكتمل.
            */}
            <p>
              معسكرات مباشرة بمواعيد معلنة، ومسجّلة تتعلّم فيها بالوقت المناسب
              لك. اطّلع على المحتوى وطريقة التقديم في صفحة كل معسكر.
            </p>
          </div>
          <Link to="/bootcamps" className="editorial-text-link">
            كل المعسكرات ←
          </Link>
        </div>

        <div className="editorial-frame">
          {/*
            نفس مسار `/bootcamps` لا نسخةٌ ثانية منه.
            كانت الرئيسية تعرض شبكةً ساكنة ببطاقتين مختارتين سلفاً: بلا
            توسّع عند المرور، ولا أسهم، ولا عدّاد موضع — ولا وصول إلى ما
            بعد الثالث. فمعسكر مُضاف اليوم قد لا يظهر على أهمّ صفحة في
            الموقع. و`BootcampCatalogue` مكوّن مستقلّ أصلاً، فاستعماله هنا
            يجعل الشاشتين تتحسّنان معاً بدل نسختين تتباعدان.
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
        شركاء إترا — بعد المعسكرات مباشرة: من رأى البرامج يسأل «مع من؟»، والجواب
        شعارات جهات يعرفها. ويسبق نداء التعاون فيقرأ الزائر من شاركنا قبل أن
        يُدعى هو إلى الشراكة.
      */}
      <section className="editorial-partners" aria-labelledby="home-partners-title">
        <div className="editorial-frame editorial-section-head">
          <p className="editorial-index">الشركاء</p>
          <div>
            <h2 id="home-partners-title">شركاء إترا</h2>
            <p>
              جهات نبني معها المعسكرات ونفتح بها للمتعلّم أبواب التدريب والتوظيف.
            </p>
          </div>
          <Link to="/partners" className="editorial-text-link">
            كل الشركاء ←
          </Link>
        </div>
        <div className="editorial-frame">
          <PartnerStrip partners={partners} />
        </div>
      </section>

      {/*
        نداء التعاون — **شريط من سطرين لا قسم**. موضعه بعد المعسكرات مباشرة:
        من قرأ ما يُقدَّم هو من يخطر له أنه يستطيع تقديم مثله، أو أن ناديه
        يستطيع استضافته. والتفصيل كلّه في `/collaborate` — الرئيسية صفحة
        متعلّم أوّلاً، وإقحام شرح قمعٍ لا يخصّه فيها يزاحم ما جاء له.
      */}
      <section
        className="editorial-collaborate"
        aria-labelledby="editorial-collaborate-title"
      >
        <div className="editorial-frame">
          <div className="editorial-collaborate__inner">
            <div>
              <p className="editorial-index">تعاون مع إترا</p>
              <h2 id="editorial-collaborate-title">
                لديك معسكر تقدّمه، أو نادٍ يريد شراكة؟
              </h2>
              <p className="editorial-collaborate__copy">
                نفتح المجال للخبراء والجهات الطلابية لصناعة تجارب وبرامج ذات أثر
                حقيقي مع إترا.
              </p>
            </div>
            <Link to="/collaborate" className="editorial-button editorial-button--primary">
              تعرّف على مساري التعاون
            </Link>
          </div>
        </div>
      </section>

      {/*
        الإرشاد التقني — إعلان ما قبل الإطلاق، في موضع «البرامج المنشورة»
        الذي حُذف: كان يعرض كتالوج الدورات مرّةً ثانية بعد المعسكرات أعلاه
        وبعد المتجر، والصفحة لا تحتمل ثلاث قوائم لنفس البرامج. ولا رابط في
        القسم لأن لا صفحة خلفه بعد — زرٌّ يقود إلى فراغ أسوأ من إعلانٍ صريح
        ينتظر موعده.
      */}
      <section
        className="editorial-guidance"
        aria-labelledby="editorial-guidance-title"
      >
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">الإرشاد التقني</p>
            <div>
              <h2 id="editorial-guidance-title">الإرشاد التقني بصورة جديدة</h2>
              <p>
                نُعِدّ لإطلاق تجربة إرشاد تقني مبنيّة على الممارسة لا على
                المحاضرة، تقدّمها إترا لأول مرة في المملكة.
              </p>
            </div>
          </div>

          <div className="editorial-guidance__card">
            <p className="editorial-guidance__flag">قريباً</p>
            <p className="editorial-guidance__lede">
              قريباً في منصة إترا: الإرشاد التقني بصورة جديدة كلياً، وتجربة هي
              الأولى من نوعها في المملكة العربية السعودية. مرشدٌ ممارس يرافق
              مسارك، وخطة تُبنى على هدفك المهني أنت، ومتابعة تحوّل الخبرة إلى
              قرارات وعمل.
            </p>
            <ul className="editorial-guidance__points">
              <li>مرشد ممارس يرافق مسارك خطوة بخطوة، لا جلسة عابرة.</li>
              <li>خطة شخصية تُبنى على هدفك المهني ومستواك الحالي.</li>
              <li>متابعة دورية ومراجعة عملية لكل ما تُنجزه.</li>
            </ul>
            <p className="editorial-guidance__note">
              موعد الإطلاق وتفاصيل الانضمام يُعلنان قريباً.
            </p>
          </div>
        </div>
      </section>

      <section
        className="editorial-reviews"
        aria-labelledby="editorial-reviews-title"
      >
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">التجارب</p>
            <div>
              <h2 id="editorial-reviews-title">تجارب متعلّمي إترا</h2>
              <p>
                كلمات من مرّوا بالتجربة: إرشاد مباشر، ومتابعة أسبوعية، ومهارة
                تُبنى خطوة بخطوة.
              </p>
            </div>
          </div>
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
          <div className="editorial-section-head">
            <p className="editorial-index">المرشدون</p>
            <div>
              <h2 id="editorial-mentors-title">مرشدو إترا</h2>
              <p>
                خبراء يمارسون المهنة اليوم، ينقلون للمتعلّم معايير سوق العمل
                وأدواته كما هي، ويجهّزونه لفرصته الأولى بمشروع يثبت جاهزيته.
              </p>
            </div>
          </div>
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
            <p className="editorial-mentors__cta-title">كن أحد مرشدي إترا</p>
            <p className="editorial-mentors__cta-copy">
              خبرتك العملية هي أقصر طريق يختصره من يبدأ اليوم. قدّم ملفّك، وشارك
              في تجهيز الجيل القادم من المتخصصين.
            </p>
            <Link to="/mentor-join" className="editorial-mentors__cta-link">
              قدّم ملفّك ←
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
