/**
 * حسابات نتائج الاختبار — دوال نقيّة تقرؤها مراجعة الطالب ولوحة المرشد معاً،
 * فلا يختلف «كم سؤالاً أخطأ» بين الشاشتين.
 *
 * السؤال المتروك لا صفّ له في `QuizAnswer` (التسليم يرسل ما أُجيب فقط)، فهو
 * يُشتقّ من عدد أسئلة الاختبار لا من الإجابات المخزّنة.
 */

export type AnswerOutcome = {
  questionId: string;
  selectedOptionId: string | null;
  isCorrect: boolean | null;
};

export type Outcome = 'CORRECT' | 'WRONG' | 'UNANSWERED';

/**
 * إجابة بلا خيار مختار «متروكة» لا «خاطئة»: الواجهة ترسل السؤال الأول فارغاً
 * حين ينتهي الوقت بلا إجابة (الخادم يشترط صفّاً واحداً)، فيُخزَّن `false`.
 */
export function outcomeOf(answer: AnswerOutcome | undefined): Outcome {
  if (!answer?.selectedOptionId) return 'UNANSWERED';
  return answer.isCorrect === true ? 'CORRECT' : 'WRONG';
}

export type AttemptBreakdown = {
  totalQuestions: number;
  correct: number;
  wrong: number;
  unanswered: number;
};

export function attemptBreakdown(
  answers: AnswerOutcome[],
  totalQuestions: number,
): AttemptBreakdown {
  const seen = new Set<string>();
  let correct = 0;
  let wrong = 0;
  for (const answer of answers) {
    if (seen.has(answer.questionId)) continue;
    seen.add(answer.questionId);
    const outcome = outcomeOf(answer);
    if (outcome === 'CORRECT') correct += 1;
    else if (outcome === 'WRONG') wrong += 1;
  }
  return {
    totalQuestions,
    correct,
    wrong,
    unanswered: Math.max(0, totalQuestions - correct - wrong),
  };
}

export type ReviewQuestionInput = {
  id: string;
  text: string;
  type: string;
  points: number;
  order: number;
  options: { id: string; text: string; order: number; isCorrect: boolean }[];
};

export type ReviewAnswerInput = AnswerOutcome & { pointsAwarded: number };

export type ReviewedQuestion = {
  id: string;
  text: string;
  type: string;
  points: number;
  pointsAwarded: number;
  outcome: Outcome;
  selectedOptionId: string | null;
  /** `null` لسؤال بلا خيار صحيح مخزَّن (لا يقع في MCQ/صح-خطأ المُتحقَّق منها). */
  correctOptionId: string | null;
  options: { id: string; text: string }[];
};

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

/**
 * مراجعة محاولة **مسلَّمة**: إجابة الطالب والحلّ الصحيح لكل سؤال. قرار المالك
 * (2026-11-02): الحلّ يظهر للطالب فور إنهاء المحاولة، لا بعد الاجتياز وحده.
 * المسار لا يقبل محاولة جارية، فلا كشف قبل التسليم.
 */
export function reviewAttempt(
  questions: ReviewQuestionInput[],
  answers: ReviewAnswerInput[],
): ReviewedQuestion[] {
  const byQuestion = new Map<string, ReviewAnswerInput>();
  for (const answer of answers) {
    if (!byQuestion.has(answer.questionId)) byQuestion.set(answer.questionId, answer);
  }
  return [...questions].sort(byOrder).map((question) => {
    const answer = byQuestion.get(question.id);
    const options = [...question.options].sort(byOrder);
    return {
      id: question.id,
      text: question.text,
      type: question.type,
      points: question.points,
      pointsAwarded: answer?.pointsAwarded ?? 0,
      outcome: outcomeOf(answer),
      selectedOptionId: answer?.selectedOptionId ?? null,
      correctOptionId: options.find((option) => option.isCorrect)?.id ?? null,
      options: options.map((option) => ({ id: option.id, text: option.text })),
    };
  });
}

export type QuestionStat = {
  questionId: string;
  text: string;
  order: number;
  answered: number;
  correct: number;
  /** نسبة الصحيح من المجيبين (٠–١٠٠)، `null` حين لم يُجب أحد. */
  correctRate: number | null;
  /** أكثر خيار خاطئ اختاره الطلاب — يكشف المفهوم الملتبس لا السؤال وحده. */
  commonWrongOption: { id: string; text: string; count: number } | null;
};

export function questionStats(
  questions: ReviewQuestionInput[],
  answers: ReviewAnswerInput[],
): QuestionStat[] {
  return [...questions].sort(byOrder).map((question) => {
    const answered = answers.filter(
      (answer) => answer.questionId === question.id && outcomeOf(answer) !== 'UNANSWERED',
    );
    const correct = answered.filter((answer) => outcomeOf(answer) === 'CORRECT').length;
    const wrongCounts = new Map<string, number>();
    for (const answer of answered) {
      if (outcomeOf(answer) === 'WRONG' && answer.selectedOptionId) {
        wrongCounts.set(
          answer.selectedOptionId,
          (wrongCounts.get(answer.selectedOptionId) ?? 0) + 1,
        );
      }
    }
    let commonWrongOption: QuestionStat['commonWrongOption'] = null;
    for (const [optionId, count] of wrongCounts) {
      if (commonWrongOption && count <= commonWrongOption.count) continue;
      const option = question.options.find((row) => row.id === optionId);
      if (option) commonWrongOption = { id: option.id, text: option.text, count };
    }
    return {
      questionId: question.id,
      text: question.text,
      order: question.order,
      answered: answered.length,
      correct,
      correctRate: answered.length ? Math.round((correct / answered.length) * 100) : null,
      commonWrongOption,
    };
  });
}
