import { useState } from 'react'
import { Badge } from '../Badge/Badge'
import { formatArNumber, formatArPercent } from '../../lib/formatAr'
import type { AttemptReview, QuizBreakdown, ReviewOutcome } from '../../lib/studentWork'
import './QuizAttemptReview.css'

const OUTCOME: Record<ReviewOutcome, { label: string; tone: 'success' | 'error' | 'gray' }> = {
  CORRECT: { label: 'إجابة صحيحة', tone: 'success' },
  WRONG: { label: 'إجابة خاطئة', tone: 'error' },
  UNANSWERED: { label: 'لم تُجب', tone: 'gray' },
}

/** شريط الصحيح/الخاطئ/المتروك — يُقرأ بالأرقام لا باللون وحده. */
export function QuizBreakdownBar({ breakdown, compact = false }: { breakdown: QuizBreakdown; compact?: boolean }) {
  const total = Math.max(1, breakdown.totalQuestions)
  const parts = [
    { key: 'correct', value: breakdown.correct, label: 'صحيحة' },
    { key: 'wrong', value: breakdown.wrong, label: 'خاطئة' },
    { key: 'unanswered', value: breakdown.unanswered, label: 'متروكة' },
  ] as const
  return (
    <div className={`quiz-breakdown ${compact ? 'quiz-breakdown--compact' : ''}`.trim()}>
      <div
        className="quiz-breakdown__bar"
        role="img"
        aria-label={`${formatArNumber(breakdown.correct)} صحيحة، ${formatArNumber(breakdown.wrong)} خاطئة، ${formatArNumber(breakdown.unanswered)} متروكة من ${formatArNumber(breakdown.totalQuestions)}`}
      >
        {parts.map((part) =>
          part.value ? (
            <span
              key={part.key}
              className={`quiz-breakdown__seg quiz-breakdown__seg--${part.key}`}
              style={{ width: `${(part.value / total) * 100}%` }}
            />
          ) : null,
        )}
      </div>
      <ul className="quiz-breakdown__legend">
        {parts.map((part) =>
          part.key === 'unanswered' && !part.value ? null : (
            <li key={part.key} className={`quiz-breakdown__item quiz-breakdown__item--${part.key}`}>
              <span aria-hidden="true" className="quiz-breakdown__dot" />
              <strong>{formatArNumber(part.value)}</strong> {part.label}
            </li>
          ),
        )}
      </ul>
    </div>
  )
}

/**
 * مراجعة محاولة مسلَّمة سؤالاً سؤالاً: ما اختاره الطالب، وأين أخطأ، والحلّ
 * الصحيح بجانبه. الخادم لا يراجع محاولة جارية، فلا كشف قبل التسليم.
 */
export function QuizAttemptReview({
  review,
  audience = 'student',
}: {
  review: AttemptReview
  audience?: 'student' | 'mentor'
}) {
  const mistakes = review.questions.filter((question) => question.outcome !== 'CORRECT')
  const [onlyMistakes, setOnlyMistakes] = useState(audience === 'student' && mistakes.length > 0)
  const shown = onlyMistakes ? mistakes : review.questions
  const self = audience === 'student'

  return (
    <section className="quiz-review" aria-label="مراجعة الإجابات">
      <header className="quiz-review__head">
        <div>
          <h2>
            {self ? 'مراجعة إجاباتك' : `إجابات ${review.student?.fullName ?? 'الطالب'}`} — المحاولة{' '}
            {formatArNumber(review.attempt.attemptNo)}
          </h2>
          <p>
            الدرجة {formatArPercent(review.attempt.score ?? 0)} · درجة النجاح{' '}
            {formatArPercent(review.quiz.passingScore)}
          </p>
        </div>
        <Badge tone={review.attempt.passed ? 'success' : 'error'}>
          {review.attempt.passed ? 'ناجح' : 'لم يجتز'}
        </Badge>
      </header>

      <QuizBreakdownBar breakdown={review.breakdown} />

      <div className="quiz-review__filters" role="group" aria-label="تصفية الأسئلة">
        <button
          type="button"
          aria-pressed={!onlyMistakes}
          className={!onlyMistakes ? 'is-active' : ''}
          onClick={() => setOnlyMistakes(false)}
        >
          كل الأسئلة ({formatArNumber(review.questions.length)})
        </button>
        <button
          type="button"
          aria-pressed={onlyMistakes}
          className={onlyMistakes ? 'is-active' : ''}
          onClick={() => setOnlyMistakes(true)}
          disabled={!mistakes.length}
        >
          الأخطاء والمتروك ({formatArNumber(mistakes.length)})
        </button>
      </div>

      {shown.length ? (
        <ol className="quiz-review__list">
          {shown.map((question) => {
            const number = review.questions.indexOf(question) + 1
            const outcome = OUTCOME[question.outcome]
            return (
              <li key={question.id} className={`quiz-review__q quiz-review__q--${question.outcome.toLowerCase()}`}>
                <div className="quiz-review__q-head">
                  <span className="quiz-review__num">سؤال {formatArNumber(number)}</span>
                  <Badge tone={outcome.tone}>{outcome.label}</Badge>
                  <span className="quiz-review__points">
                    {formatArNumber(question.pointsAwarded)} / {formatArNumber(question.points)} نقطة
                  </span>
                </div>
                <p className="quiz-review__text">{question.text}</p>
                <ul className="quiz-review__options">
                  {question.options.map((option) => {
                    const chosen = option.id === question.selectedOptionId
                    const correct = option.id === question.correctOptionId
                    const state = correct ? 'correct' : chosen ? 'chosen-wrong' : 'plain'
                    return (
                      <li key={option.id} className={`quiz-review__opt quiz-review__opt--${state}`}>
                        <span className="quiz-review__mark" aria-hidden="true">
                          {correct ? '✓' : chosen ? '✗' : ''}
                        </span>
                        <span className="quiz-review__opt-text">{option.text}</span>
                        {chosen ? <em>{self ? 'إجابتك' : 'إجابة الطالب'}</em> : null}
                        {correct ? <em>الإجابة الصحيحة</em> : null}
                      </li>
                    )
                  })}
                </ul>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="quiz-review__empty">أجبت عن كل الأسئلة إجابة صحيحة — أحسنت.</p>
      )}
    </section>
  )
}
