import type {
  LabDefinition,
  PublicDefinition,
  SubmissionPayload,
  Family,
} from "@etra/guidance-labs/browser";
export type Track = {
  id: string;
  title: string;
  family: Family;
  canAuthor?: boolean;
};
export type LabRow = {
  id: string;
  trackId: string;
  title: string;
  family: Family;
  kind: LabDefinition["kind"];
  revision: number;
  version: number;
  publishedAt: string | null;
  draft?: LabDefinition;
};
export type Attempt = {
  id: string;
  labId: string;
  trackId: string;
  enrollmentId: string | null;
  labVersion: number;
  definition: PublicDefinition;
  payload: SubmissionPayload;
  revision: number;
  status: "draft" | "submitted" | "reviewed" | "changes_requested";
  score: number | null;
  passed: boolean | null;
  /** Additional workspace days allow practice, not new mentor review work. */
  canRequestReview?: boolean;
  artifactHash: string | null;
  review: {
    feedback: string;
    criteria: { id: string; points: number; comment: string }[];
  } | null;
  createdAt: string;
  archivedAt?: string | null;
  student?: { id: string; name: string };
  integrity?: boolean;
  solution?: string;
  solutionFiles?: LabDefinition["solutionFiles"];
};
export const STATUS_LABELS = {
  draft: "قيد العمل",
  submitted: "بانتظار مراجعة المرشد",
  reviewed: "تمت المراجعة",
  changes_requested: "مطلوب تعديل",
};
export type HistoryRow = Pick<
  Attempt,
  | "id"
  | "labId"
  | "trackId"
  | "labVersion"
  | "status"
  | "score"
  | "passed"
  | "createdAt"
  | "archivedAt"
> & { title: string; family: Family };
