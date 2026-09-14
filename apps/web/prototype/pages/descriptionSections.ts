/**
 * بنية وصف المعسكر كما يكتبه الأدمن نصّاً عادياً.
 *
 * المحرّر لا يحفظ HTML غنيّاً؛ الأدمن يكتب «📚 ماذا ستتعلم؟» ثم سطر إيموجي
 * وحده فوق كل موضوع، و«🗓️ المدة: 3 أيام» و«✅ طالب…». كانت الصفحة تعرض ذلك
 * أسطراً متساوية، فتقرأ العين جداراً. هنا نقرأ نيّة كل سطر من شكله لنعرضه
 * بشبكة مواضيع وقائمة حقائق وقائمة تحقّق — والنصّ نفسه لا تُغيَّر كلمة منه،
 * ويبقى نصّاً يُصيَّر عبر React لا HTML.
 */

export type DescriptionBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "topic"; title: string; text: string }
  | { kind: "fact"; label: string; value: string }
  | { kind: "check"; text: string }
  | { kind: "bullet"; text: string };

export type DescriptionSection = {
  /** `null` للمقدّمة التي تسبق أول عنوان. */
  title: string | null;
  blocks: DescriptionBlock[];
};

/** إيموجي الزينة في أول السطر: رموز، معدِّلات لون البشرة، ZWJ، ومحدِّد النمط. */
const DECORATION =
  /^(?:[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D\u20E3]|\s)+/u;
const CHECK = /^[✅✔☑]/u;
const BULLET = /^(?:[-•*·]|\d{1,2}[.)])\s+/u;
const MARKDOWN_HEADING = /^#{1,3}\s+/;
/** «المدة: ٣ أيام» — تسمية قصيرة بلا رابط ثم قيمة. */
const FACT = /^([^:：]{1,24})[:：]\s*(\S.*)$/u;

function isHeading(text: string, decorated: boolean): boolean {
  if (MARKDOWN_HEADING.test(text)) return true;
  if (text.length > 48) return false;
  if (/[؟?:：]$/u.test(text) && !/[:：]./u.test(text)) return true;
  // سطر قصير يبدأ بإيموجي بلا نقطتين («💡 نصيحة مهمة») عنوانٌ لا فقرة.
  return decorated && text.length <= 40 && !/[:：.،]/u.test(text);
}

export function descriptionSections(source: string): DescriptionSection[] {
  const sections: DescriptionSection[] = [];
  let current: DescriptionSection = { title: null, blocks: [] };
  /** سطر إيموجي وحده يعلن موضوعاً: السطر التالي عنوانه، والذي بعده شرحه. */
  let topicMarker = false;
  let pendingTopic: string | null = null;

  const flushTopic = () => {
    if (pendingTopic !== null) {
      current.blocks.push({ kind: "topic", title: pendingTopic, text: "" });
      pendingTopic = null;
    }
  };
  const flushSection = () => {
    flushTopic();
    if (current.blocks.length) sections.push(current);
  };

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const text = line.replace(DECORATION, "").trim();
    const decorated = text.length < line.length;

    if (!text) {
      flushTopic();
      topicMarker = true;
      continue;
    }

    if (topicMarker) {
      topicMarker = false;
      pendingTopic = text;
      continue;
    }

    if (CHECK.test(line)) {
      flushTopic();
      current.blocks.push({ kind: "check", text });
      continue;
    }

    if (BULLET.test(text)) {
      flushTopic();
      current.blocks.push({ kind: "bullet", text: text.replace(BULLET, "") });
      continue;
    }

    if (isHeading(text, decorated)) {
      flushSection();
      current = {
        title: text.replace(MARKDOWN_HEADING, "").replace(/[:：]$/u, "").trim(),
        blocks: [],
      };
      continue;
    }

    // شرح الموضوع يسبق فحص «التسمية: القيمة»: شرحٌ فيه نقطتان يبقى شرحاً.
    if (pendingTopic !== null) {
      current.blocks.push({ kind: "topic", title: pendingTopic, text });
      pendingTopic = null;
      continue;
    }

    const [, label, value] = FACT.exec(text) ?? [];
    if (label && value && !/https?/i.test(label)) {
      current.blocks.push({ kind: "fact", label: label.trim(), value: value.trim() });
      continue;
    }

    current.blocks.push({ kind: "paragraph", text });
  }

  flushSection();
  return sections;
}

/**
 * موضع المنهج بين أقسام الوصف: بعد قسم «ما ستتعلّمه» مباشرة — القارئ يرى
 * الوعد ثم دليله (الوحدات والدروس) قبل الجمهور والتفاصيل. وإن لم يكتب
 * الأدمن مواضيع فالمنهج بعد الوصف كلّه.
 */
export function curriculumInsertionIndex(
  sections: readonly DescriptionSection[],
): number {
  const learn = sections.findIndex(
    (section) => section.blocks.filter((b) => b.kind === "topic").length >= 2,
  );
  return learn === -1 ? sections.length : learn + 1;
}

export type BlockGroup =
  | { kind: "paragraph"; items: { text: string }[] }
  | { kind: "topic"; items: { title: string; text: string }[] }
  | { kind: "fact"; items: { label: string; value: string }[] }
  | { kind: "check"; items: { text: string }[] }
  | { kind: "bullet"; items: { text: string }[] };

/** الكتل المتتالية من النوع نفسه تُعرض قائمةً واحدة لا عناصر متفرّقة. */
export function groupBlocks(blocks: readonly DescriptionBlock[]): BlockGroup[] {
  const groups: BlockGroup[] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    const { kind, ...item } = block;
    if (last && last.kind === kind) {
      (last.items as object[]).push(item);
    } else {
      groups.push({ kind, items: [item] } as BlockGroup);
    }
  }
  return groups;
}
