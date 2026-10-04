import type { GuidanceEvidenceFileRef, GuidanceEvidenceFileType } from '@etra/validators';
import type { EvidenceFileAccess } from './evidence-file-rules';

export const GUIDANCE_EVIDENCE_FILES_REPOSITORY = Symbol('GUIDANCE_EVIDENCE_FILES_REPOSITORY');

export type Fail<R extends string> = { ok: false; reason: R };
export type UploadFail = 'NOT_FOUND' | 'NOT_ACTIVE' | 'EXPIRED' | 'TOO_MANY';

export interface EvidenceFileContent extends EvidenceFileAccess {
  fileName: string;
  contentType: string;
  data: Uint8Array;
}

export interface GuidanceEvidenceFilesRepository {
  /** يحفظ الملف مسودةً عند صاحب الاشتراك — تحت قفله، وبسقف المسودات. */
  create(input: {
    userId: string;
    enrollmentId: string;
    fileName: string;
    contentType: GuidanceEvidenceFileType;
    sha256: string;
    data: Uint8Array<ArrayBuffer>;
    maxDrafts: number;
    now: Date;
  }): Promise<{ ok: true; file: GuidanceEvidenceFileRef } | Fail<UploadFail>>;
  find(fileId: string): Promise<EvidenceFileContent | null>;
  /** يحذف مسودة صاحبها؛ الملف الذي دخل تسليماً لا يُحذف. */
  removeDraft(input: { userId: string; fileId: string }): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'ATTACHED'>>;
  /** يحذف المسودات التي لم تدخل تسليماً منذ ما قبل `before`. */
  purgeDrafts(before: Date): Promise<number>;
}
