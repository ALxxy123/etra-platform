import { describe, expect, it } from "vitest";
import { cleanBootcampDescription } from "./bootcampDetailContent";
import {
  curriculumInsertionIndex,
  descriptionSections,
  groupBlocks,
} from "./descriptionSections";

/** وصف معسكر الشبكات المنشور كما يحفظه المحرّر — بتعليقاته وإيموجيه. */
const published = cleanBootcampDescription(
  [
    "معسكر الشبكات العملي · 3 أيام",
    "من لا تعرف شيئاً عن الشبكات إلى مهندس يبني بنية تحتية حقيقية في 3 أيام مكثّفة",
    "",
    "<!-- ماذا ستتعلم -->",
    "",
    "📚 ماذا ستتعلم؟",
    "🔀",
    "",
    "VLANs & Trunking",
    "",
    "تقسيم الشبكات وعزل الـ Traffic",
    "",
    "🔁",
    "",
    "OSPF Routing",
    "",
    "توجيه ديناميكي متقدم بين الأجهزة",
    "",
    "<!-- تفاصيل المعسكر -->",
    "",
    "⚙️ تفاصيل المعسكر",
    "🗓️ المدة: 3 أيام مكثّفة",
    "",
    "🛠️ المحاكاة: Packet Tracer / EVE-NG",
    "",
    "<!-- من يقدّم المعسكر --> 👨🏻‍💻",
    "",
    "ريان البلوي",
    "",
    "مدرب تقني متخصص في الشبكات · مدرب معتمد من إترا",
    "",
    " <!-- لمن هذا المعسكر -->",
    "",
    "🎯 لمن هذا المعسكر؟",
    "✅ طالب أو خريج يريد دخول مجال الشبكات",
    "✅ موظف تقني يريد ترقية مهاراته",
  ].join("\n"),
);

describe("descriptionSections", () => {
  it("يعيد بناء المقدّمة والمواضيع والحقائق وقائمة الجمهور دون تغيير النصّ", () => {
    expect(descriptionSections(published)).toEqual([
      {
        title: null,
        blocks: [
          { kind: "paragraph", text: "معسكر الشبكات العملي · 3 أيام" },
          {
            kind: "paragraph",
            text: "من لا تعرف شيئاً عن الشبكات إلى مهندس يبني بنية تحتية حقيقية في 3 أيام مكثّفة",
          },
        ],
      },
      {
        title: "ماذا ستتعلم؟",
        blocks: [
          { kind: "topic", title: "VLANs & Trunking", text: "تقسيم الشبكات وعزل الـ Traffic" },
          { kind: "topic", title: "OSPF Routing", text: "توجيه ديناميكي متقدم بين الأجهزة" },
        ],
      },
      {
        title: "تفاصيل المعسكر",
        blocks: [
          { kind: "fact", label: "المدة", value: "3 أيام مكثّفة" },
          { kind: "fact", label: "المحاكاة", value: "Packet Tracer / EVE-NG" },
          {
            kind: "topic",
            title: "ريان البلوي",
            text: "مدرب تقني متخصص في الشبكات · مدرب معتمد من إترا",
          },
        ],
      },
      {
        title: "لمن هذا المعسكر؟",
        blocks: [
          { kind: "check", text: "طالب أو خريج يريد دخول مجال الشبكات" },
          { kind: "check", text: "موظف تقني يريد ترقية مهاراته" },
        ],
      },
    ]);
  });

  it("يضع المنهج بعد قسم المواضيع، أو بعد الوصف كلّه إن لم توجد", () => {
    expect(curriculumInsertionIndex(descriptionSections(published))).toBe(2);
    expect(curriculumInsertionIndex(descriptionSections("نص عادي"))).toBe(1);
  });

  it("يُبقي النصّ العادي فقرات في مقدّمة واحدة", () => {
    expect(descriptionSections("نص عادي\n\nتفاصيل إضافية")).toEqual([
      {
        title: null,
        blocks: [
          { kind: "paragraph", text: "نص عادي" },
          { kind: "paragraph", text: "تفاصيل إضافية" },
        ],
      },
    ]);
  });

  it("يقرأ عناوين ماركداون والنقاط المرقّمة والشرطات", () => {
    expect(descriptionSections("## المتطلبات\n- حاسوب\n1. إنترنت")).toEqual([
      {
        title: "المتطلبات",
        blocks: [
          { kind: "bullet", text: "حاسوب" },
          { kind: "bullet", text: "إنترنت" },
        ],
      },
    ]);
  });

  it("لا يُنشئ أقساماً فارغة", () => {
    expect(descriptionSections("")).toEqual([]);
    expect(descriptionSections("📚 ماذا ستتعلم؟\n🎯 لمن؟")).toEqual([]);
  });

  it("يجمع الكتل المتتالية من النوع نفسه", () => {
    const [, learn] = descriptionSections(published);
    expect(groupBlocks(learn!.blocks)).toHaveLength(1);
    const [, , details] = descriptionSections(published);
    expect(groupBlocks(details!.blocks).map((g) => g.kind)).toEqual([
      "fact",
      "topic",
    ]);
  });
});
