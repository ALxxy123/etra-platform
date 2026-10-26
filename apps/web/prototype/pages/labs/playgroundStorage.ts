import { filesSchema, type LabFile } from "@etra/guidance-labs/browser";
export const playgroundKey = (owner: string) =>
  `etra-lab-playground:${encodeURIComponent(owner)}`;
const modes = new Set([
  "javascript",
  "typescript",
  "python",
  "linux",
  "static",
  "react-ts",
  "vue",
  "angular",
  "svelte",
  "solid",
  "vanilla-ts",
]);
export function readPlayground(owner: string): Record<string, LabFile[]> {
  if (!owner) return {};
  try {
    const raw = sessionStorage.getItem(playgroundKey(owner));
    if (!raw || raw.length > 900000) return {};
    const data = JSON.parse(raw) as {
      owner: string;
      updatedAt: number;
      drafts: Record<string, unknown>;
    };
    if (
      data.owner !== owner ||
      Date.now() - data.updatedAt > 7 * 86400000 ||
      !data.drafts ||
      typeof data.drafts !== "object"
    )
      return {};
    return Object.fromEntries(
      Object.entries(data.drafts).filter(
        ([mode, files]) =>
          modes.has(mode) && filesSchema.safeParse(files).success,
      ),
    ) as Record<string, LabFile[]>;
  } catch {
    return {};
  }
}
export function savePlayground(
  owner: string,
  drafts: Record<string, LabFile[] | undefined>,
) {
  if (!owner) throw Error("لا توجد جلسة لحفظ المسودة المحلية");
  const data = JSON.stringify({ owner, updatedAt: Date.now(), drafts });
  if (data.length > 900000)
    throw Error("المسودات المحلية كبيرة؛ نزّل ملفاتك قبل المغادرة.");
  sessionStorage.setItem(playgroundKey(owner), data);
}
