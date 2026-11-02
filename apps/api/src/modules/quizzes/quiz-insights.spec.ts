import { describe, expect, it } from 'vitest';
import {
  attemptBreakdown,
  questionStats,
  reviewAttempt,
} from './quiz-insights';

const QUESTIONS = [
  {
    id: 'q2',
    text: 'الثاني',
    type: 'MCQ',
    points: 1,
    order: 1,
    options: [
      { id: 'q2a', text: 'أ', order: 0, isCorrect: false },
      { id: 'q2b', text: 'ب', order: 1, isCorrect: true },
      { id: 'q2c', text: 'ج', order: 2, isCorrect: false },
    ],
  },
  {
    id: 'q1',
    text: 'الأول',
    type: 'TRUE_FALSE',
    points: 2,
    order: 0,
    options: [
      { id: 'q1t', text: 'صح', order: 0, isCorrect: true },
      { id: 'q1f', text: 'خطأ', order: 1, isCorrect: false },
    ],
  },
  {
    id: 'q3',
    text: 'الثالث',
    type: 'MCQ',
    points: 1,
    order: 2,
    options: [
      { id: 'q3a', text: 'أ', order: 0, isCorrect: true },
      { id: 'q3b', text: 'ب', order: 1, isCorrect: false },
    ],
  },
];

describe('attemptBreakdown', () => {
  it('يعدّ الصحيح والخاطئ ويشتقّ المتروك من عدد الأسئلة', () => {
    expect(
      attemptBreakdown(
        [
          { questionId: 'q1', selectedOptionId: 'q1t', isCorrect: true },
          { questionId: 'q2', selectedOptionId: 'q2a', isCorrect: false },
        ],
        3,
      ),
    ).toEqual({ totalQuestions: 3, correct: 1, wrong: 1, unanswered: 1 });
  });

  /**
   * الواجهة ترسل السؤال الأول بلا خيار حين ينتهي الوقت دون إجابة، فيُخزَّن
   * `isCorrect=false`. عدّه «خطأً» يقول للطالب إنه أخطأ في سؤال لم يجبه.
   */
  it('الإجابة بلا خيار مختار متروكة لا خاطئة', () => {
    expect(
      attemptBreakdown([{ questionId: 'q1', selectedOptionId: null, isCorrect: false }], 3),
    ).toEqual({ totalQuestions: 3, correct: 0, wrong: 0, unanswered: 3 });
  });

  it('لا يعدّ السؤال المكرّر مرّتين', () => {
    expect(
      attemptBreakdown(
        [
          { questionId: 'q1', selectedOptionId: 'q1t', isCorrect: true },
          { questionId: 'q1', selectedOptionId: 'q1t', isCorrect: true },
        ],
        1,
      ).correct,
    ).toBe(1);
  });
});

describe('reviewAttempt', () => {
  const answers = [
    { questionId: 'q1', selectedOptionId: 'q1t', isCorrect: true, pointsAwarded: 2 },
    { questionId: 'q2', selectedOptionId: 'q2c', isCorrect: false, pointsAwarded: 0 },
  ];

  it('يرتّب الأسئلة ويصف نتيجة كلٍّ منها', () => {
    const review = reviewAttempt(QUESTIONS, answers);
    expect(review.map((row) => [row.id, row.outcome])).toEqual([
      ['q1', 'CORRECT'],
      ['q2', 'WRONG'],
      ['q3', 'UNANSWERED'],
    ]);
    expect(review[1]).toMatchObject({ selectedOptionId: 'q2c', correctOptionId: 'q2b' });
  });

  it('يكشف الحلّ لكل سؤال حتى المتروك — دون تسريب `isCorrect` في الخيارات', () => {
    const review = reviewAttempt(QUESTIONS, answers);
    expect(review.map((row) => row.correctOptionId)).toEqual(['q1t', 'q2b', 'q3a']);
    expect(JSON.stringify(review)).not.toContain('isCorrect');
  });
});

describe('questionStats', () => {
  it('يحسب نسبة الصواب وأكثر خيار خاطئ شيوعاً', () => {
    const stats = questionStats(QUESTIONS, [
      { questionId: 'q2', selectedOptionId: 'q2b', isCorrect: true, pointsAwarded: 1 },
      { questionId: 'q2', selectedOptionId: 'q2c', isCorrect: false, pointsAwarded: 0 },
      { questionId: 'q2', selectedOptionId: 'q2c', isCorrect: false, pointsAwarded: 0 },
      { questionId: 'q2', selectedOptionId: 'q2a', isCorrect: false, pointsAwarded: 0 },
    ]);
    const q2 = stats.find((row) => row.questionId === 'q2');
    expect(q2).toMatchObject({
      answered: 4,
      correct: 1,
      correctRate: 25,
      commonWrongOption: { id: 'q2c', count: 2 },
    });
    expect(stats.find((row) => row.questionId === 'q3')?.correctRate).toBeNull();
  });
});
