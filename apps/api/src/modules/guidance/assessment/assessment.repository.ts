import type {
  GuidanceAttemptStage,
  GuidanceAttemptStatus,
  GuidanceQuestionInput,
  GuidanceQuestionKind,
} from '@etra/validators';
import type {
  BankQuestion,
  GuidanceBrief,
  QuestionSnapshot,
  SkillResult,
  TrackContext,
} from './assessment-types';

export const GUIDANCE_ASSESSMENT_REPOSITORY = Symbol('GUIDANCE_ASSESSMENT_REPOSITORY');

export interface AttemptRecord {
  id: string;
  userId: string;
  status: GuidanceAttemptStatus;
  stage: GuidanceAttemptStage;
  rulesVersion: string;
  goal: string;
  background: string;
  weeklyHours: number;
  targetRole: string | null;
  chosenTrackId: string | null;
  recommendedTrackId: string | null;
  trackVersionId: string | null;
  questions: QuestionSnapshot[];
  answers: Map<string, string>;
  startedAt: Date;
  completedAt: Date | null;
  updatedAt: Date;
}

export interface NewAttempt {
  userId: string;
  stage: GuidanceAttemptStage;
  rulesVersion: string;
  goal: string;
  background: string;
  weeklyHours: number;
  targetRole: string | null;
  chosenTrackId: string | null;
  trackVersionId: string | null;
  questions: QuestionSnapshot[];
}

export interface ResultRecord {
  id: string;
  attemptId: string;
  userId: string;
  trackVersionId: string;
  rulesVersion: string;
  recommendedLevelKey: string | null;
  skills: SkillResult[];
  brief: GuidanceBrief;
  createdAt: Date;
}

export interface AdminQuestionRecord extends BankQuestion {
  archivedAt: Date | null;
  createdAt: Date;
  used: boolean;
}

/** نتيجة كتابة مشروطة بحالة المحاولة — التعارض يُردّ 409 لا يُبتلع. */
export type AttemptWrite = 'ok' | 'not_in_progress' | 'wrong_stage';

export interface GuidanceAssessmentRepository {
  // سياق المسار المنشور
  publishedTrackContext(slug: string): Promise<TrackContext | null>;
  trackContextByVersion(versionId: string): Promise<TrackContext | null>;
  publishedTracks(): Promise<{ id: string; slug: string; title: string }[]>;

  // البنك
  activeSkillQuestions(skillIds: string[], trackVersionId?: string): Promise<BankQuestion[]>;
  activeExplorationQuestions(): Promise<BankQuestion[]>;
  /** كل الأسئلة التي عُرضت على المستخدم في محاولاته السابقة. */
  seenQuestionIds(userId: string): Promise<string[]>;

  // المحاولات
  findInProgress(userId: string): Promise<AttemptRecord | null>;
  countCompletedSince(userId: string, since: Date): Promise<number>;
  /** null إن وُجدت محاولة جارية (الفهرس الجزئي يحكم عند التزامن). */
  createAttempt(data: NewAttempt): Promise<AttemptRecord | null>;
  findAttempt(id: string): Promise<AttemptRecord | null>;
  listAttempts(userId: string): Promise<AttemptRecord[]>;
  saveAnswer(attemptId: string, stage: GuidanceAttemptStage, questionId: string, optionKey: string): Promise<AttemptWrite>;
  enterSkillsStage(
    attemptId: string,
    data: { chosenTrackId: string; recommendedTrackId: string | null; trackVersionId: string; questions: QuestionSnapshot[] },
  ): Promise<AttemptWrite>;
  /** يُكمل المحاولة ويكتب نتيجتها في معاملة واحدة بعد قفل صفّها. */
  completeAttempt(
    attemptId: string,
    result: Omit<ResultRecord, 'id' | 'createdAt' | 'attemptId'>,
  ): Promise<AttemptWrite>;
  abandonAttempt(attemptId: string): Promise<AttemptWrite>;
  findResult(attemptId: string): Promise<ResultRecord | null>;

  // إدارة البنك
  listQuestions(filter: { skillId?: string; kind?: GuidanceQuestionKind; includeArchived?: boolean }): Promise<AdminQuestionRecord[]>;
  findQuestion(id: string): Promise<AdminQuestionRecord | null>;
  createQuestion(input: GuidanceQuestionInput, actorId: string): Promise<AdminQuestionRecord>;
  updateQuestion(id: string, input: GuidanceQuestionInput, actorId: string): Promise<AdminQuestionRecord>;
  archiveQuestion(id: string, reason: string, actorId: string): Promise<void>;
  activeSkillExists(skillId: string): Promise<boolean>;
}
