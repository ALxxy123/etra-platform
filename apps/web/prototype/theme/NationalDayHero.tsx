import { Link } from "react-router-dom";

/** The supplied campaign artwork is intentional: it preserves the approved
 * posters, map, Arabic lettering and exact composition without redrawing them.
 * Real links over the artwork keep the campaign keyboard and screen-reader usable.
 */
export function NationalDayHero() {
  return (
    <section
      className="national-reference"
      aria-label="اليوم الوطني — اعثر على برنامجك التقني"
    >
      <img
        className="national-reference__image"
        src="/illustrations/national-day-reference.png"
        alt=""
        width={1450}
        height={627}
        fetchPriority="high"
      />
      <div className="national-reference__accessible">
        <h1>اعثر على برنامجك التقني، وابدأ بما يناسبك.</h1>
        <p>
          همّة تقنية لوطن طموح. إترا منصة سعودية للتعلّم التقني تجمع المعسكرات
          والورش والإرشاد وملخصات إترا Bit والشهادات. خصم اليوم الوطني يصل إلى
          30%.
        </p>
      </div>
      <a
        className="national-reference__link national-reference__finder"
        href="#programme-finder"
        aria-label="ساعدني أختار"
      />
      <Link
        className="national-reference__link national-reference__browse"
        to="/store/products"
        aria-label="استعرض البرامج"
      />
      <Link
        className="national-reference__link national-reference__programmes"
        to="/bootcamps"
        aria-label="استعرض معسكرات إترا وعروض اليوم الوطني"
      />
    </section>
  );
}

export function NationalDayPosters() {
  return (
    <div className="national-reference-posters">
      <img
        src="/illustrations/national-day-reference.png"
        alt="معسكرات إترا لتصميم الشبكات والبنية التحتية والتحليل الذكي للبيانات — خصم اليوم الوطني يصل إلى 30%"
        width={1450}
        height={627}
      />
    </div>
  );
}
