/** Best-effort contact redaction, not a general personal-name classifier. */
export function redactContactData(value: string): string {
  return value
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) =>
      String(
        digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0x6f0 ? 0x6f0 : 0x660),
      ),
    )
    .split('')
    .filter((character) => {
      const code = character.charCodeAt(0);
      return (
        (code >= 32 && code !== 127) || code === 9 || code === 10 || code === 13
      );
    })
    .join('')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+?\d[\d ().-]{7,}\d)/g, (match) =>
      /^\d{4}-\d{2}-\d{2}(?:\s*-\s*\d{4}-\d{2}-\d{2})?$/.test(match)
        ? match
        : '[redacted-number]',
    )
    .replace(
      /\b(?:sk-or-v1-|sk-proj-|Bearer\s+)[A-Za-z0-9_-]+/gi,
      '[redacted-secret]',
    );
}
export function publicText(
  value: string | null | undefined,
  max: number,
): string | null {
  if (value == null) return null;
  return redactContactData(value.slice(0, max))
    .replace(/https?:\/\/[^\s<>"']+/gi, '[removed-link]')
    .replace(/<[^>]*>/g, '')
    .slice(0, max);
}
