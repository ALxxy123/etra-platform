import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Logo3D } from "../../components/Logo3D/Logo3D";
import { bootcampCover } from "../../lib/bootcampMedia";
import { bootcampBadge, type Bootcamp } from "../../lib/bootcamps";
import { showcaseBootcamps } from "./homeCopy";

/**
 * واجهة الهيرو: أغلفة معسكرات حقيقية مصفوفة كرزمة، الأمامية رابطٌ مباشر.
 *
 * كان الهيرو يعرض الشعار مجسَّماً وحده: جميل، لكنه لا يقول ماذا يُباع هنا.
 * الأغلفة تُري الزائر المنتج نفسه في الثانية الأولى. والشعار المجسَّم يبقى
 * حيث لا أغلفة بعد — أثناء التحميل أو حين لا معسكر منشور — فلا يُترك فراغ.
 */
export function HeroShowcase({
  bootcamps,
  ready,
}: {
  bootcamps: Bootcamp[];
  ready: boolean;
}) {
  const picks = ready ? showcaseBootcamps(bootcamps) : [];

  if (picks.length === 0) {
    return (
      <div className="home-showcase home-showcase--logo">
        <Logo3D />
      </div>
    );
  }

  return (
    <div
      className={`home-showcase home-showcase--${picks.length}`}
      aria-label="من معسكرات إترا"
      role="group"
    >
      {picks.map((bootcamp, index) => {
        const cover = bootcampCover(bootcamp);
        const badge = index === 0 ? bootcampBadge(bootcamp) : null;
        return (
          <Link
            key={bootcamp.course.id}
            to={`/bootcamps/${bootcamp.course.slug}`}
            className={`home-showcase__card home-showcase__card--${index}`}
            // البطاقتان الخلفيتان زينةٌ بصرية لمعسكرات مذكورة في الشريط أدناه:
            // تبقيان نقرتين للفأرة وتخرجان من ترتيب لوحة المفاتيح.
            tabIndex={index === 0 ? undefined : -1}
            aria-hidden={index === 0 ? undefined : true}
          >
            <img
              className={cover.isUploaded ? undefined : "is-curated"}
              src={cover.src}
              alt=""
              width={640}
              height={400}
              // الغلافان الأماميان أكبر عنصر مرئي في الشاشة الأولى (عنصر LCP):
              // `lazy` يؤجّل جلبهما حتى يُحسب التخطيط فيتأخر أهمّ رسم في الصفحة
              // — وعلى الجوال كان الغلاف الثاني هو عنصر LCP نفسه. الثالث خلفهما
              // وتحت الطيّ غالباً فيبقى كسولاً.
              loading={index < 2 ? "eager" : "lazy"}
              fetchPriority={index === 0 ? "high" : undefined}
              decoding="async"
            />
            <span className="home-showcase__caption">
              <span className="home-showcase__title">{bootcamp.course.title}</span>
              {badge ? (
                <span className={`home-showcase__badge home-showcase__badge--${badge.tone}`}>
                  {badge.text}
                </span>
              ) : null}
              {index === 0 ? <ArrowLeft aria-hidden size={18} strokeWidth={2} /> : null}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
