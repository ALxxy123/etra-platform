export type ManagedAssignment = {
  id: string;
  title: string;
  description?: string | null;
  kind?: "HOMEWORK" | "PROJECT";
  isRequired?: boolean;
  requirements?: string | null;
  deliverables?: string | null;
  rubric?: string | null;
  maxScore: number;
  dueAt?: string | null;
  /** يُرفقه الخادم للمرشد وحده. */
  _count?: { submissions: number };
};

export function localDateTime(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function draftForAssignment(item?: ManagedAssignment) {
  return {
    title: item?.title ?? "",
    description: item?.description ?? "",
    kind: item?.kind ?? ("HOMEWORK" as "HOMEWORK" | "PROJECT"),
    isRequired: item?.isRequired ?? false,
    requirements: item?.requirements ?? "",
    deliverables: item?.deliverables ?? "",
    rubric: item?.rubric ?? "",
    maxScore: String(item?.maxScore ?? 100),
    dueAt: localDateTime(item?.dueAt),
  };
}

export type AssignmentDraft = ReturnType<typeof draftForAssignment>;

export function assignmentPayload(draft: AssignmentDraft) {
  const title = draft.title.trim();
  const maxScore = Number(draft.maxScore);
  if (title.length < 2 || title.length > 200)
    throw new Error("اكتب عنوانًا من حرفين إلى ٢٠٠ حرف.");
  if (!Number.isInteger(maxScore) || maxScore < 1 || maxScore > 1000)
    throw new Error("الدرجة النهائية يجب أن تكون عددًا صحيحًا من ١ إلى ١٠٠٠.");
  if (draft.dueAt && !Number.isFinite(new Date(draft.dueAt).getTime()))
    throw new Error("أدخل موعد تسليم صالحًا.");
  // الحقل الممسوح يُرسل `null` لا نصّاً فارغاً: فيُمحى فعلاً عند التعديل.
  const optional = (value: string) => value.trim() || null;
  return {
    title,
    description: optional(draft.description),
    kind: draft.kind,
    isRequired: draft.isRequired,
    requirements: optional(draft.requirements),
    deliverables: optional(draft.deliverables),
    rubric: optional(draft.rubric),
    maxScore,
    dueAt: draft.dueAt ? new Date(draft.dueAt).toISOString() : null,
  };
}
