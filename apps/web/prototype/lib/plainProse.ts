/**
 * تحويل نصّ الأدمن العادي إلى بنية تُقرأ.
 *
 * ## العطل
 *
 * حقل الوصف خانة نصّ حرّ، والأدمن يكتب فيها كما يكتب في أي محرّر: فقرة
 * تمهيد، ثم سطر ينتهي بنقطتين، ثم نقاط تبدأ بشرطة أو نجمة. وكانت تُعرض
 * كلّها في `<p>` واحد بـ`white-space: pre-line` — فتظهر جداراً من الأسطر
 * المتساوية بلا عناوين ولا نقاط ولا تنفّس، ويُقرأ للقارئ الآلي فقرةً واحدة
 * طويلة لا قائمة.
 *
 * ## القرار
 *
 * لا محرّر غنيّ ولا HTML من المستخدم — كلاهما يفتح باب XSS ويطلب تنقية.
 * الأدمن يبقى يكتب نصّاً عادياً، ونحن نقرأ نيّته من شكل السطر. والناتج
 * عناصر React لا HTML، فلا شيء يُحقن.
 */

export type ProseBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }

/** بادئات النقاط التي يكتبها الناس فعلاً. */
const BULLET = /^\s*[-–—•*·]\s+/

/**
 * سطر ينتهي بنقطتين وهو قصير: عنوان لا جملة.
 *
 * القيد على الطول ضروري: جملة طويلة قد تنتهي بنقطتين وهي ليست عنواناً،
 * وترقيتها عنواناً يكسر تسلسل العناوين للقارئ الآلي.
 */
function isHeading(line: string): boolean {
  const text = line.trim()
  return (
    text.length > 0 &&
    text.length <= 80 &&
    (/[:：]$/.test(text) || /^#{1,6}\s+\S/.test(text))
  )
}

export function parsePlainProse(
  source: string | null | undefined,
): ProseBlock[] {
  if (!source) return []

  const blocks: ProseBlock[] = []
  let paragraph: string[] = []
  let list: string[] = []

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ kind: "paragraph", text: paragraph.join(" ") })
      paragraph = []
    }
  }
  const flushList = () => {
    if (list.length) {
      blocks.push({ kind: "list", items: list })
      list = []
    }
  }
  const flushAll = () => {
    flushParagraph()
    flushList()
  }

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim()

    if (line === "") {
      flushAll()
      continue
    }

    if (BULLET.test(line)) {
      // النقطة تُنهي الفقرة التي قبلها: نصّ تمهيد ثم قائمة، لا خلط.
      flushParagraph()
      list.push(line.replace(BULLET, "").trim())
      continue
    }

    flushList()

    if (isHeading(line)) {
      flushParagraph()
      // النقطتان علامة ترقيم للعنوان لا جزء منه.
      blocks.push({
        kind: "heading",
        text: line
          .replace(/^#{1,6}\s+/, "")
          .replace(/[:：]$/, "")
          .trim(),
      })
      continue
    }

    paragraph.push(line)
  }

  flushAll()
  return blocks
}
