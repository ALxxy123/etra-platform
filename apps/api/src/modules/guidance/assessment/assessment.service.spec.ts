import {
  ConflictException,
  HttpException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SettingsService } from '../../settings/settings.service';
import { S, exploration, knowledge, scenario, trackContext } from './assessment.fixtures';
import type {
  AdminQuestionRecord,
  AttemptRecord,
  GuidanceAssessmentRepository,
  NewAttempt,
  ResultRecord,
} from './assessment.repository';
import type { BankQuestion, TrackContext } from './assessment-types';
import { GuidanceAssessmentService } from './assessment.service';

const ME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

class FakeRepo implements GuidanceAssessmentRepository {
  tracks: TrackContext[] = [trackContext(), trackContext({ trackId: 't2', trackSlug: 'data', trackTitle: 'تحليل البيانات', versionId: 'v2' })];
  bank: BankQuestion[] = [];
  attempts = new Map<string, AttemptRecord>();
  results = new Map<string, ResultRecord>();
  used = new Set<string>();
  private seq = 0;

  async publishedTrackContext(slug: string) { return this.tracks.find((t) => t.trackSlug === slug) ?? null; }
  async trackContextByVersion(id: string) { return this.tracks.find((t) => t.versionId === id) ?? null; }
  async publishedTracks() { return this.tracks.map((t) => ({ id: t.trackId, slug: t.trackSlug, title: t.trackTitle })); }
  async activeSkillQuestions(ids: string[]) { return this.bank.filter((q) => q.skillId && ids.includes(q.skillId)); }
  async activeExplorationQuestions() { return this.bank.filter((q) => q.kind === 'EXPLORATION'); }
  async seenQuestionIds(userId: string) {
    return [...this.attempts.values()].filter((a) => a.userId === userId).flatMap((a) => a.questions.map((q) => q.id));
  }
  async findInProgress(userId: string) {
    return [...this.attempts.values()].find((a) => a.userId === userId && a.status === 'IN_PROGRESS') ?? null;
  }
  async countCompletedSince(userId: string) {
    return [...this.attempts.values()].filter((a) => a.userId === userId && a.status === 'COMPLETED').length;
  }
  async createAttempt(data: NewAttempt) {
    if (await this.findInProgress(data.userId)) return null;
    const id = `00000000-0000-4000-a000-${String(++this.seq).padStart(12, '0')}`;
    const now = new Date();
    const attempt: AttemptRecord = {
      ...data, id, status: 'IN_PROGRESS', recommendedTrackId: null, answers: new Map(),
      startedAt: now, completedAt: null, updatedAt: now,
    };
    this.attempts.set(id, attempt);
    return attempt;
  }
  async findAttempt(id: string) { return this.attempts.get(id) ?? null; }
  async listAttempts(userId: string) { return [...this.attempts.values()].filter((a) => a.userId === userId); }
  private state(id: string, stage: string | null) {
    const a = this.attempts.get(id)!;
    if (a.status !== 'IN_PROGRESS') return 'not_in_progress' as const;
    if (stage && a.stage !== stage) return 'wrong_stage' as const;
    return 'ok' as const;
  }
  async saveAnswer(id: string, stage: 'EXPLORATION' | 'SKILLS', questionId: string, optionKey: string) {
    const s = this.state(id, stage);
    if (s === 'ok') this.attempts.get(id)!.answers.set(questionId, optionKey);
    return s;
  }
  async enterSkillsStage(id: string, data: { chosenTrackId: string; recommendedTrackId: string | null; trackVersionId: string; questions: AttemptRecord['questions'] }) {
    const s = this.state(id, 'EXPLORATION');
    if (s !== 'ok') return s;
    const a = this.attempts.get(id)!;
    Object.assign(a, { stage: 'SKILLS', chosenTrackId: data.chosenTrackId, recommendedTrackId: data.recommendedTrackId, trackVersionId: data.trackVersionId, questions: [...a.questions, ...data.questions] });
    return s;
  }
  async completeAttempt(id: string, result: Omit<ResultRecord, 'id' | 'createdAt' | 'attemptId'>) {
    const s = this.state(id, 'SKILLS');
    if (s !== 'ok') return s;
    Object.assign(this.attempts.get(id)!, { status: 'COMPLETED', completedAt: new Date() });
    this.results.set(id, { ...result, id: `r-${id}`, attemptId: id, createdAt: new Date() });
    return s;
  }
  async abandonAttempt(id: string) {
    const s = this.state(id, null);
    if (s === 'ok') this.attempts.get(id)!.status = 'ABANDONED';
    return s;
  }
  async findResult(id: string) { return this.results.get(id) ?? null; }
  async listQuestions() { return [] as AdminQuestionRecord[]; }
  async findQuestion(id: string) {
    const q = this.bank.find((b) => b.id === id);
    return q ? { ...q, archivedAt: null, createdAt: new Date(), used: this.used.has(id) } : null;
  }
  async createQuestion() { return {} as AdminQuestionRecord; }
  async updateQuestion() { return {} as AdminQuestionRecord; }
  async archiveQuestion() {}
  async activeSkillExists() { return true; }
}

const settings = { get: async () => 3 } as unknown as SettingsService;
const intake = { goal: 'أريد أن أبني خدمات خلفية احترافية', background: 'STUDENT' as const, weeklyHours: 5 };

describe('GuidanceAssessmentService', () => {
  let repo: FakeRepo;
  let service: GuidanceAssessmentService;

  beforeEach(() => {
    repo = new FakeRepo();
    repo.bank = [
      knowledge(S.http, 1, 'http-k'), scenario(S.http, 2, 'http-s'),
      knowledge(S.api, 1, 'api-k'), scenario(S.api, 3, 'api-s'),
      exploration('interest', { build: { backend: 2 }, analyze: { data: 3 } }),
    ];
    service = new GuidanceAssessmentService(repo, settings);
  });

  it('مسار مختار ⇒ يبدأ من المهارات بلقطة أسئلة وإصدار قواعد، والأسئلة بلا إجابات صحيحة', async () => {
    const view = await service.start(ME, { ...intake, trackSlug: 'backend' });
    expect(view).toMatchObject({ stage: 'SKILLS', status: 'IN_PROGRESS', resumeIndex: 0, progress: { answered: 0, total: 4 } });
    expect(JSON.stringify(view.questions)).not.toMatch(/correct|score|trackWeights/);
    expect(repo.attempts.get(view.id)!.rulesVersion).toBe('v1');
  });

  it('«لا أعرف» ⇒ يبدأ بالاستكشاف', async () => {
    const view = await service.start(ME, intake);
    expect(view.stage).toBe('EXPLORATION');
    expect(view.questions).toHaveLength(1);
  });

  it('محاولة جارية ⇒ 409 بمعرّفها للاستئناف، لا محاولة ثانية', async () => {
    const first = await service.start(ME, { ...intake, trackSlug: 'backend' });
    const error = await service.start(ME, intake).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getResponse().attemptId).toBe(first.id);
  });

  it('حدّ المحاولات المكتملة خلال ٣٠ يوماً ⇒ 429', async () => {
    for (let i = 0; i < 3; i += 1) {
      const a = await service.start(ME, { ...intake, trackSlug: 'backend' });
      await service.complete(ME, a.id);
    }
    const error = await service.start(ME, { ...intake, trackSlug: 'backend' }).catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(429);
  });

  it('الاستئناف (AC-01): موضع أول سؤال بلا إجابة ويحفظ ما أُجيب', async () => {
    const view = await service.start(ME, { ...intake, trackSlug: 'backend' });
    const first = view.questions[0]!;
    await service.answer(ME, view.id, { questionId: first.id, optionKey: first.options[0]!.key });
    const resumed = await service.current(ME);
    expect(resumed).toMatchObject({ id: view.id, resumeIndex: 1, answers: { [first.id]: first.options[0]!.key } });
  });

  it('محاولة طالب آخر ⇒ 404 لا 403 (AC-04)', async () => {
    const view = await service.start(ME, { ...intake, trackSlug: 'backend' });
    await expect(service.get(OTHER, view.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.answer(OTHER, view.id, { questionId: view.questions[0]!.id, optionKey: 'a' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.result(OTHER, view.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('خيار أو سؤال خارج المحاولة ⇒ 422', async () => {
    const view = await service.start(ME, { ...intake, trackSlug: 'backend' });
    await expect(service.answer(ME, view.id, { questionId: view.questions[0]!.id, optionKey: 'zzz' })).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(service.answer(ME, view.id, { questionId: '00000000-0000-4000-8000-00000000beef', optionKey: 'a' })).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('الاستكشاف ⇒ توصية ⇒ اختيار مسار آخر مسموح (التوصية ليست حكماً)', async () => {
    const view = await service.start(ME, intake);
    await service.answer(ME, view.id, { questionId: view.questions[0]!.id, optionKey: 'analyze' });
    const withRec = await service.get(ME, view.id);
    expect(withRec.recommendation[0]).toMatchObject({ slug: 'data', title: 'تحليل البيانات' });
    const chosen = await service.chooseTrack(ME, view.id, { trackSlug: 'backend' });
    expect(chosen).toMatchObject({ stage: 'SKILLS', track: { slug: 'backend' } });
    expect(repo.attempts.get(view.id)!.recommendedTrackId).toBe('t2');
    // إجابات الاستكشاف لا تُعدَّل بعد انتهاء مرحلتها
    await expect(service.answer(ME, view.id, { questionId: view.questions[0]!.id, optionKey: 'build' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('الإكمال يكتب التقرير مرة واحدة، وغير المُجاب «غير مقاس»، والإكمال الثاني 409', async () => {
    const view = await service.start(ME, { ...intake, trackSlug: 'backend' });
    const http = view.questions.filter((q) => q.skillName === 'HTTP')
    for (const q of http) await service.answer(ME, view.id, { questionId: q.id, optionKey: q.options[0]!.key });
    const report = await service.complete(ME, view.id);
    expect(report.skills.find((s) => s.name === 'تصميم API')).toMatchObject({ status: 'UNMEASURED' });
    expect(report.skills.find((s) => s.name === 'HTTP')).toMatchObject({ status: 'MEASURED' });
    expect(report.brief.unmeasured).toContain('قواعد البيانات');
    await expect(service.complete(ME, view.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('الإكمال قبل اختيار المسار ⇒ 409', async () => {
    const view = await service.start(ME, intake);
    await expect(service.complete(ME, view.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('مسار بلا أسئلة في البنك ⇒ 422 ولا محاولة فارغة', async () => {
    repo.bank = [];
    await expect(service.start(ME, { ...intake, trackSlug: 'backend' })).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(repo.attempts.size).toBe(0);
  });

  it('السؤال المستعمل لا يُعدَّل — 409', async () => {
    const q = repo.bank[0]!;
    repo.used.add(q.id);
    await expect(
      service.updateQuestion(q.id, { kind: 'KNOWLEDGE', skillId: S.http, difficulty: 1, variantGroup: 'x', prompt: 'سؤال معدّل طويل', options: [{ key: 'a', text: 'أ', correct: true }, { key: 'b', text: 'ب', correct: false }] }, ME),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
