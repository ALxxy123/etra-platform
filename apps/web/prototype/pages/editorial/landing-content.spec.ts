import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const file = resolve(import.meta.dirname, "LandingPage.tsx");
const mentorRailFile = resolve(import.meta.dirname, "MentorRail.tsx");

describe("approved ETRA homepage content", () => {
  it("introduces ETRA before rendering live bootcamps", () => {
    const source = readFileSync(file, "utf8");
    // الحارس على الترتيب لا العدد: العدد في العنوان يتغيّر بتغيّر ما تعدّه
    // الجملة تحته، والذي يجب ألّا يتغيّر أن التعريف يسبق المعسكرات الحيّة.
    const aboutIndex = source.indexOf("طرق لتتعلّم التقنية");
    const bootcampIndex = source.indexOf("المعسكرات القادمة");
    expect(aboutIndex).toBeGreaterThan(-1);
    expect(bootcampIndex).toBeGreaterThan(aboutIndex);
  });

  /**
   * كان التخطيط المرقَّم يعرض ٠١ ثم ٠٢ ثم ٠٥ ثم ٠٦ ثم ٠٨: حُذفت أقسام ولم
   * يُعَد ترتيب الباقي، فرأى الزائر فجوات في ترقيم مقصود. التسميات صارت
   * تصنيفية، فلا يعود الترقيم.
   */
  it("labels sections by category, never by a sequence number", () => {
    const source = readFileSync(file, "utf8");
    expect(source).not.toMatch(/editorial-index">\s*\d/);
  });

  it("uses the real public bootcamp endpoint and no fake trust claims", () => {
    const source = readFileSync(file, "utf8");
    expect(source).toMatch(/path:\s*["']\/courses\/bootcamps["']/);
    // كتالوج الدورات لم يعد على الرئيسية: كان يعرض البرامج نفسها مرّةً ثالثة
    // بعد شريط المعسكرات وصفحة المتجر. مكانه الآن إعلان الإرشاد التقني.
    expect(source).not.toMatch(/path:\s*["']\/courses\?pageSize=/);
    expect(source).not.toContain("آلاف المتعلّمين");
    expect(source).not.toContain("★★★★★");
    // صورة المرشد تصل من الخادم (`mentor.avatarUrl`) — لا رابط صور مُختلَق
    // مكتوب في الصفحة.
    expect(source).not.toMatch(/avatarUrl:\s*["']/);
  });

  /**
   * كان القسم كلُّه رهن طلب المعسكرات. ولمّا صار للمرشدين مصدرٌ ثانٍ لا
   * يمرّ بالشبكة، صار ربطه بالطلب يُخفي بطاقةً حاضرةً لتعثّر جلبٍ لا
   * تحتاجه. الحالة تتبع مصدر القسم الفعلي لا أقرب طلبٍ إليه.
   */
  it("gates the mentors section on its own source, not on the bootcamps fetch", () => {
    const source = readFileSync(file, "utf8");
    expect(source).toContain("status={mentorsStatus}");
    expect(source).toContain('subject="mentors"');
    expect(source).toMatch(
      /FEATURED_MENTORS\.length > 0 \? "success" : bootcamps\.status/,
    );
  });

  it("delegates bootcamp imagery to the shared cover source", () => {
    const source = readFileSync(file, "utf8");
    // الرئيسية لا تختار صورة معسكر بنفسها: البطاقة تقرأ الغلاف المرفوع من
    // `lib/bootcampMedia.ts`. مسار ثانٍ هنا يعني صورتين مختلفتين لمعسكر واحد.
    expect(source).not.toContain("thumbnailUrl");
    // ولا ترسم الشريط بنفسها: `BootcampCatalogue` هو نفسه المستعمل في
    // `/bootcamps`، فتتحسّن الشاشتان معاً ولا تتباعد نسختان منه.
    expect(source).toContain("<BootcampCatalogue");
    expect(source).not.toContain('className="camp-grid"');
  });

  it("keeps the approved full-page section order", () => {
    const source = readFileSync(file, "utf8");
    const ordered = [
      "المعسكرات القادمة",
      // إعلان الإرشاد التقني حلّ محلّ «البرامج المنشورة» في موضعه
      "الإرشاد التقني بصورة جديدة",
      "تجارب متعلّمي إترا",
      // مرشدو إترا آخر قسم: القارئ يختم على وجوه من يقوده ودعوة انضمام مفتوحة
      "مرشدو إترا",
      "كن أحد مرشدي إترا",
    ];
    let cursor = -1;
    for (const label of ordered) {
      const next = source.indexOf(label);
      expect(next).toBeGreaterThan(cursor);
      cursor = next;
    }
  });

  it("mentor cards show the uploaded photo at a readable size", () => {
    const pageSource = readFileSync(file, "utf8");
    const railSource = readFileSync(mentorRailFile, "utf8");
    // الصورة من الخادم بمقاس مضاعف للشاشات عالية الكثافة، لا رقاقة ٥٨px
    expect(railSource).toContain("editorial-mentor-card__photo");
    expect(railSource).toContain('width={112}');
    // الدعوة الختامية خارج حالات التحميل — باب الانضمام لا يُغلق أبدًا
    expect(pageSource.indexOf("editorial-mentors__cta")).toBeGreaterThan(
      pageSource.lastIndexOf("</EditorialDerivedState>"),
    );
  });

  it("delegates mentor presentation to the continuous rail", () => {
    const source = readFileSync(file, "utf8");

    expect(source).toContain('from "./MentorRail"');
    expect(source).toContain("<MentorRail mentors={mentors} />");
    expect(source).not.toContain('className="editorial-mentors__grid"');
  });

  it("makes the mentor rail continuous, pausable, and motion-safe", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "landing-editorial.css"),
      "utf8",
    );

    expect(source).toContain("@keyframes editorial-mentor-rail");
    expect(source).toMatch(/:hover[\s\S]*animation-play-state:\s*paused/);
    expect(source).toMatch(
      /:focus-within[\s\S]*animation-play-state:\s*paused/,
    );
    expect(source).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*editorial-mentors__track/,
    );
    expect(source).toContain("scroll-snap-type: inline mandatory");
  });
});
