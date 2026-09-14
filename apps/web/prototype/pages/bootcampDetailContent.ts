const TEXT_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

const LEVEL_LABELS: Record<string, string> = {
  BEGINNER: "مبتدئ",
  INTERMEDIATE: "متوسط",
  ADVANCED: "متقدم",
};

export function formatLevel(level: string | null | undefined): string | null {
  const value = level?.trim();
  return value ? (LEVEL_LABELS[value] ?? value) : null;
}

export function formatContentDuration(
  durationMinutes: number | null | undefined,
): string | null {
  if (
    !durationMinutes ||
    !Number.isFinite(durationMinutes) ||
    durationMinutes <= 0
  )
    return null;
  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;
  const formattedHours =
    hours === 0
      ? null
      : hours === 1
        ? "ساعة"
        : hours === 2
          ? "ساعتان"
          : `${hours.toLocaleString("ar-SA")} ساعات`;
  const formattedMinutes = minutes
    ? `${minutes.toLocaleString("ar-SA")} دقيقة`
    : null;
  return `${[formattedHours, formattedMinutes].filter(Boolean).join(" و")} محتوى`;
}

function decodeTextEntities(value: string): string {
  return value.replace(
    /&(#(?:x[0-9a-f]+|\d+)|amp|apos|gt|lt|nbsp|quot);/gi,
    (entity, name: string) => {
      if (name.startsWith("#")) {
        const hexadecimal = name[1]?.toLowerCase() === "x";
        const codePoint = Number.parseInt(
          name.slice(hexadecimal ? 2 : 1),
          hexadecimal ? 16 : 10,
        );
        return Number.isSafeInteger(codePoint) &&
          codePoint > 0 &&
          codePoint <= 0x10ffff
          ? String.fromCodePoint(codePoint)
          : entity;
      }
      return TEXT_ENTITIES[name.toLowerCase()] ?? entity;
    },
  );
}

/**
 * Normalises old rich-text descriptions into the plain-text grammar consumed
 * by PlainProse. Markup is removed rather than rendered, so legacy content can
 * regain headings and lists without creating an HTML injection path.
 */
export function cleanBootcampDescription(
  source: string | null | undefined,
): string {
  if (!source) return "";

  // Covers values escaped once by the editor and then escaped again in a
  // legacy migration, without recursively interpreting arbitrary chains.
  const decoded = decodeTextEntities(decodeTextEntities(source));
  return decoded
    .replace(
      /<\s*(?:script|style)(?:\s[^>]*)?>[\s\S]*?<\s*\/\s*(?:script|style)\s*>/gi,
      "\n",
    )
    .replace(/(?:\r?\n)?<!--[\s\S]*?-->(?:\r?\n)?/g, "\n")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li(?:\s[^>]*)?>/gi, "\n- ")
    .replace(/<\s*\/\s*li\s*>/gi, "")
    .replace(/<\s*h[1-6](?:\s[^>]*)?>/gi, "\n")
    .replace(/<\s*\/\s*h[1-6]\s*>/gi, ":\n")
    .replace(/<\s*\/?\s*(?:ul|ol)(?:\s[^>]*)?>/gi, "")
    .replace(/<\s*\/?\s*(?:p|div)(?:\s[^>]*)?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}(?=- )/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
