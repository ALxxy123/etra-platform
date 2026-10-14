import { z } from "zod";

export type ExternalRecipient = { email: string; fullName: string };
export const MAX_EXTERNAL_RECIPIENTS = 2000;
const emailSchema = z.string().email().max(254);

export function mapExternalRows(
  rows: string[][],
  emailColumn: number,
  nameColumn: number,
) {
  if (emailColumn < 0 || emailColumn === nameColumn)
    throw new Error("اختر عمود البريد وعموداً مختلفاً للاسم.");
  if (rows.length > MAX_EXTERNAL_RECIPIENTS + 1)
    throw new Error("الحد الأقصى ٢٬٠٠٠ صف لكل ملف.");
  const recipients: ExternalRecipient[] = [];
  const issues: { row: number; reason: string }[] = [];
  const seen = new Set<string>();
  rows.slice(1).forEach((values, index) => {
    if (values.every((value) => !value.trim())) return;
    const email = (values[emailColumn] ?? "").trim().toLowerCase();
    const fullName = nameColumn < 0 ? "" : (values[nameColumn] ?? "").trim();
    const reason = !emailSchema.safeParse(email).success
      ? "بريد غير صالح"
      : fullName.length > 100
        ? "الاسم أطول من ١٠٠ حرف"
        : seen.has(email)
          ? "عنوان مكرر"
          : null;
    if (reason) issues.push({ row: index + 2, reason });
    else {
      seen.add(email);
      recipients.push({ email, fullName });
    }
  });
  return { recipients, issues };
}
