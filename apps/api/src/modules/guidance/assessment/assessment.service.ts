import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  AnswerGuidanceQuestionInput,
  ChooseGuidanceTrackInput,
  GuidanceQuestionInput,
  GuidanceQuestionKind,
  StartGuidanceAssessmentInput,
} from '@etra/validators';
import { SettingsService } from '../../settings/settings.service';
import { GuidanceAccessService } from '../core/guidance-access.service';
import {
  GUIDANCE_ASSESSMENT_REPOSITORY,
  type AttemptRecord,
  type AttemptWrite,
  type GuidanceAssessmentRepository,
} from './assessment.repository';
import { buildBrief, rankTracks, scoreSkills } from './assessment-scoring';
import { ASSESSMENT_RULES_VERSION, type TrackContext } from './assessment-types';
import {
  selectExplorationQuestions,
  selectSkillQuestions,
  toPublicQuestion,
} from './question-selection';

const DAY = 24 * 60 * 60 * 1000;

/**
 * التقييم الذكي والتقرير المجاني (§05، §06، §15).
 *
 * - المحاولة ملك صاحبها: محاولة غيره تُعامل «غير موجودة» (404) لا «ممنوعة»
 *   (403) — لا نكشف وجود معرّف لا يخصّه (AC-04).
 * - كل كتابة مشروطة بحالة المحاولة ومرحلتها تحت قفل صفّها في المستودع.
 * - النتيجة لقطة تُكتب مرة واحدة مع إكمال المحاولة، ولا تتغيّر بعدها.
 */
@Injectable()
export class GuidanceAssessmentService {
  constructor(
    @Inject(GUIDANCE_ASSESSMENT_REPOSITORY)
    private readonly repo: GuidanceAssessmentRepository,
    private readonly settings: SettingsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  // ─────────────────────────────── الطالب ───────────────────────────────

  async start(userId: string, input: StartGuidanceAssessmentInput) {
    const inProgress = await this.repo.findInProgress(userId);
    if (inProgress) {
      throw new ConflictException({ message: 'لديك تقييم قيد التقدّم — أكمله أو ألغه أولاً', attemptId: inProgress.id });
    }

    const limit = await this.settings.get('guidance.assessment.maxPer30Days');
    const recent = await this.repo.countCompletedSince(userId, new Date(Date.now() - 30 * DAY));
    if (recent >= limit) {
      throw new HttpException(
        `بلغت حدّ التقييمات (${limit}) خلال ٣٠ يوماً — تقريرك الأخير متاح في «تقاريري»`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const seen = await this.repo.seenQuestionIds(userId);
    let track: TrackContext | null = null;
    let questions;
    if (input.trackSlug) {
      track = await this.repo.publishedTrackContext(input.trackSlug);
      if (!track) throw new UnprocessableEntityException('المسار المختار غير متاح');
      await this.access?.assertTrack({ id: userId, role: 'STUDENT' }, track.trackId, { write: true });
      questions = await this.skillQuestions(track, seen);
    } else {
      questions = selectExplorationQuestions(await this.repo.activeExplorationQuestions(), seen);
      if (questions.length === 0) {
        throw new UnprocessableEntityException('اختر مساراً — أسئلة الاستكشاف غير متاحة حالياً');
      }
    }

    const attempt = await this.repo.createAttempt({
      userId,
      stage: track ? 'SKILLS' : 'EXPLORATION',
      rulesVersion: ASSESSMENT_RULES_VERSION,
      goal: input.goal,
      background: input.background,
      weeklyHours: input.weeklyHours,
      targetRole: input.targetRole ?? null,
      chosenTrackId: track?.trackId ?? null,
      trackVersionId: track?.versionId ?? null,
      questions,
    });
    if (!attempt) throw new ConflictException('لديك تقييم قيد التقدّم — أكمله أو ألغه أولاً');
    return this.view(attempt);
  }

  async current(userId: string) {
    const attempt = await this.repo.findInProgress(userId);
    return attempt && await this.attemptVisible(attempt) ? this.view(attempt) : null;
  }

  async get(userId: string, attemptId: string) {
    return this.view(await this.owned(userId, attemptId));
  }

  async history(userId: string) {
    const all = await this.repo.listAttempts(userId);
    const attempts = [];
    for (const attempt of all) if (await this.attemptVisible(attempt)) attempts.push(attempt);
    return attempts.map((a) => ({
      id: a.id,
      status: a.status,
      stage: a.stage,
      startedAt: a.startedAt,
      completedAt: a.completedAt,
    }));
  }

  async answer(userId: string, attemptId: string, input: AnswerGuidanceQuestionInput) {
    const attempt = await this.owned(userId, attemptId);
    const question = attempt.questions.find((q) => q.id === input.questionId);
    if (!question) throw new UnprocessableEntityException('السؤال ليس ضمن هذا التقييم');
    if (question.stage !== attempt.stage) {
      throw new ConflictException('هذه المرحلة انتهت — لا يمكن تعديل إجاباتها');
    }
    if (!question.options.some((o) => o.key === input.optionKey)) {
      throw new UnprocessableEntityException('خيار غير موجود في السؤال');
    }
    this.assertWrite(await this.repo.saveAnswer(attemptId, attempt.stage, input.questionId, input.optionKey));
    return this.get(userId, attemptId);
  }

  /** بعد الاستكشاف: يثبّت المسار (المقترح أو غيره) ويضيف أسئلة مهاراته. */
  async chooseTrack(userId: string, attemptId: string, input: ChooseGuidanceTrackInput) {
    const attempt = await this.owned(userId, attemptId);
    if (attempt.status !== 'IN_PROGRESS') throw new ConflictException('التقييم منتهٍ');
    if (attempt.stage !== 'EXPLORATION') throw new ConflictException('المسار محدّد بالفعل لهذا التقييم');

    const track = await this.repo.publishedTrackContext(input.trackSlug);
    if (!track) throw new UnprocessableEntityException('المسار المختار غير متاح');
    await this.access?.assertTrack({ id: userId, role: 'STUDENT' }, track.trackId, { write: true });

    const published = await this.permittedTracks(userId);
    const ranked = rankTracks(attempt.questions, attempt.answers, published.map((t) => t.slug));
    const recommended = ranked[0] ? published.find((t) => t.slug === ranked[0]!.slug) : undefined;

    const seen = [...(await this.repo.seenQuestionIds(userId)), ...attempt.questions.map((q) => q.id)];
    const questions = await this.skillQuestions(track, seen);
    this.assertWrite(
      await this.repo.enterSkillsStage(attemptId, {
        chosenTrackId: track.trackId,
        recommendedTrackId: recommended?.id ?? null,
        trackVersionId: track.versionId,
        questions,
      }),
    );
    return this.get(userId, attemptId);
  }

  /**
   * الإكمال مسموح ولو بقيت أسئلة بلا إجابة: مهاراتها تظهر «غير مقاسة» في
   * التقرير — أصدق من إجبار الطالب على التخمين.
   */
  async complete(userId: string, attemptId: string) {
    const attempt = await this.owned(userId, attemptId);
    if (attempt.status !== 'IN_PROGRESS') throw new ConflictException('التقييم منتهٍ');
    if (attempt.stage !== 'SKILLS' || !attempt.trackVersionId) {
      throw new ConflictException('اختر المسار أولاً');
    }
    // سياق الإصدار الذي بدأ عليه التقييم — لا المنشور الآن (قد يكون تغيّر).
    const track = await this.repo.trackContextByVersion(attempt.trackVersionId);
    if (!track) throw new NotFoundException('إصدار المسار غير موجود');

    const skills = scoreSkills(attempt.questions, attempt.answers, track);
    const { recommendedLevel, brief } = buildBrief(skills, track, attempt.weeklyHours);
    this.assertWrite(
      await this.repo.completeAttempt(attemptId, {
        userId,
        trackVersionId: track.versionId,
        rulesVersion: attempt.rulesVersion,
        recommendedLevelKey: recommendedLevel?.key ?? null,
        skills,
        brief,
      }),
    );
    return this.result(userId, attemptId);
  }

  async abandon(userId: string, attemptId: string) {
    await this.owned(userId, attemptId);
    this.assertWrite(await this.repo.abandonAttempt(attemptId));
  }

  async result(userId: string, attemptId: string) {
    const attempt = await this.owned(userId, attemptId);
    const result = await this.repo.findResult(attempt.id);
    if (!result) throw new NotFoundException('لا تقرير لهذا التقييم بعد');
    return {
      attemptId: attempt.id,
      goal: attempt.goal,
      weeklyHours: attempt.weeklyHours,
      completedAt: attempt.completedAt,
      rulesVersion: result.rulesVersion,
      skills: result.skills,
      brief: result.brief,
    };
  }

  // ─────────────────────────────── إدارة البنك ───────────────────────────────

  listQuestions(filter: { skillId?: string; kind?: GuidanceQuestionKind; includeArchived?: boolean }) {
    return this.repo.listQuestions(filter);
  }

  async createQuestion(input: GuidanceQuestionInput, actorId: string) {
    await this.assertQuestionSkill(input);
    return this.repo.createQuestion(input, actorId);
  }

  /** السؤال المستعمل لا يُعدَّل — الأرشفة وإنشاء بديل (لا تزوير لمحاولات قائمة). */
  async updateQuestion(id: string, input: GuidanceQuestionInput, actorId: string) {
    const question = await this.repo.findQuestion(id);
    if (!question || question.archivedAt) throw new NotFoundException('السؤال غير موجود');
    if (question.used) {
      throw new ConflictException('السؤال استُعمل في تقييمات — أرشفه وأنشئ بديلاً بمجموعة التكافؤ نفسها');
    }
    if (question.kind !== input.kind) throw new UnprocessableEntityException('لا يتغيّر نوع السؤال');
    await this.assertQuestionSkill(input);
    return this.repo.updateQuestion(id, input, actorId);
  }

  async archiveQuestion(id: string, reason: string, actorId: string) {
    const question = await this.repo.findQuestion(id);
    if (!question || question.archivedAt) throw new NotFoundException('السؤال غير موجود');
    await this.repo.archiveQuestion(id, reason, actorId);
  }

  // ─────────────────────────────── مساعدات ───────────────────────────────

  private async owned(userId: string, attemptId: string): Promise<AttemptRecord> {
    const attempt = await this.repo.findAttempt(attemptId);
    if (!attempt || attempt.userId !== userId) throw new NotFoundException('التقييم غير موجود');
    if (!(await this.attemptVisible(attempt))) throw new NotFoundException('التقييم غير موجود');
    return attempt;
  }

  private async attemptVisible(attempt: AttemptRecord): Promise<boolean> {
    if (!this.access) return true;
    const track = attempt.trackVersionId ? await this.repo.trackContextByVersion(attempt.trackVersionId) : null;
    const trackId = track?.trackId ?? attempt.chosenTrackId;
    if (!trackId) return this.access.isVisible({ id: attempt.userId, role: 'STUDENT' });
    try { await this.access.assertTrack({ id: attempt.userId, role: 'STUDENT' }, trackId); return true; }
    catch (error) { if (error instanceof NotFoundException) return false; throw error; }
  }

  private async permittedTracks(userId: string) {
    const tracks = await this.repo.publishedTracks();
    if (!this.access) return tracks;
    const ids = await this.access.visibleTrackIds({ id: userId, role: 'STUDENT' });
    return tracks.filter(track => ids.includes(track.id));
  }

  private async skillQuestions(track: TrackContext, seen: string[]) {
    const bank = await this.repo.activeSkillQuestions(track.skills.map((s) => s.skillId), track.versionId);
    const questions = selectSkillQuestions(bank, track.skills, seen);
    if (questions.length === 0) {
      throw new UnprocessableEntityException('لا أسئلة تقييم لهذا المسار بعد');
    }
    return questions;
  }

  private assertWrite(state: AttemptWrite) {
    if (state === 'not_in_progress') throw new ConflictException('التقييم منتهٍ أو ملغى');
    if (state === 'wrong_stage') throw new ConflictException('تغيّرت مرحلة التقييم — أعد التحميل');
  }

  private async assertQuestionSkill(input: GuidanceQuestionInput) {
    if (input.kind !== 'EXPLORATION' && !(await this.repo.activeSkillExists(input.skillId))) {
      throw new UnprocessableEntityException('المهارة غير موجودة أو مؤرشفة');
    }
  }

  private async view(attempt: AttemptRecord) {
    const track = attempt.trackVersionId ? await this.repo.trackContextByVersion(attempt.trackVersionId) : null;
    const names = new Map(track?.skills.map((s) => [s.skillId, s.name]) ?? []);
    const current = attempt.questions.filter((q) => q.stage === attempt.stage);
    const answered = current.filter((q) => attempt.answers.has(q.id)).length;
    const firstOpen = current.findIndex((q) => !attempt.answers.has(q.id));

    let recommendation: { slug: string; title: string; score: number }[] = [];
    if (attempt.stage === 'EXPLORATION') {
      const published = await this.permittedTracks(attempt.userId);
      recommendation = rankTracks(attempt.questions, attempt.answers, published.map((t) => t.slug)).map((r) => ({
        ...r,
        title: published.find((t) => t.slug === r.slug)!.title,
      }));
    }

    return {
      id: attempt.id,
      status: attempt.status,
      stage: attempt.stage,
      goal: attempt.goal,
      background: attempt.background,
      weeklyHours: attempt.weeklyHours,
      track: track ? { slug: track.trackSlug, title: track.trackTitle } : null,
      questions: current.map((q) => toPublicQuestion(q, names)),
      answers: Object.fromEntries(
        current.filter((q) => attempt.answers.has(q.id)).map((q) => [q.id, attempt.answers.get(q.id)!]),
      ),
      progress: { answered, total: current.length },
      /** موضع الاستئناف: أول سؤال بلا إجابة في المرحلة الحالية (AC-01). */
      resumeIndex: firstOpen === -1 ? current.length : firstOpen,
      recommendation,
      startedAt: attempt.startedAt,
      updatedAt: attempt.updatedAt,
      completedAt: attempt.completedAt,
    };
  }
}
