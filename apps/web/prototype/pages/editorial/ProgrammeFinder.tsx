import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { Bootcamp } from "../../lib/bootcamps";
import {
  recommendProgrammes,
  type ProgrammeDuration,
  type ProgrammePreferences,
} from "../../lib/programmeRecommendations";
import "./programme-finder.css";

type ProgrammeFinderProps = {
  bootcamps: Bootcamp[];
  loading: boolean;
  error?: string | null;
  onRetry: () => void;
};

export function ProgrammeFinder({ bootcamps, loading, error, onRetry }: ProgrammeFinderProps) {
  const [goal, setGoal] = useState("");
  const [level, setLevel] = useState("BEGINNER");
  const [duration, setDuration] = useState<ProgrammeDuration>("ANY");
  const [submitted, setSubmitted] = useState<ProgrammePreferences | null>(null);
  const results = submitted ? recommendProgrammes(bootcamps, submitted) : null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted({ goal, level, duration });
  }

  function retry() {
    setGoal("");
    setLevel("BEGINNER");
    setDuration("ANY");
    setSubmitted(null);
    document.getElementById("programme-goal")?.focus();
  }

  return (
    <section
      id="programme-finder"
      className="programme-finder"
      aria-labelledby="programme-finder-title"
    >
      <div className="editorial-frame programme-finder__layout">
        <div className="programme-finder__intro">
          <h2 id="programme-finder-title">
            ثلاث إجابات تقرّبك من البرنامج المناسب
          </h2>
          <p>
            نطابق إجاباتك مع المعسكرات المنشورة والمتاحة للتسجيل الآن، ثم نوضح
            سبب كل ترشيح.
          </p>
        </div>

        <form className="programme-finder__form" onSubmit={submit}>
          <label htmlFor="programme-goal">
            <span>١. ما الذي تريد تعلّمه؟</span>
            <input
              id="programme-goal"
              value={goal}
              onChange={(event) => { setGoal(event.target.value); setSubmitted(null); }}
              placeholder="مثال: تحليل البيانات"
              required
            />
          </label>

          <label htmlFor="programme-level">
            <span>٢. ما مستواك الحالي؟</span>
            <select
              id="programme-level"
              value={level}
              onChange={(event) => { setLevel(event.target.value); setSubmitted(null); }}
            >
              <option value="BEGINNER">مبتدئ</option>
              <option value="INTERMEDIATE">متوسط</option>
              <option value="ADVANCED">متقدم</option>
            </select>
          </label>

          <label htmlFor="programme-duration">
            <span>٣. ما المدة الإجمالية التي تناسبك؟</span>
            <select
              id="programme-duration"
              value={duration}
              onChange={(event) => { setDuration(event.target.value as ProgrammeDuration); setSubmitted(null); }}
            >
              <option value="ANY">لا تهمني المدة</option>
              <option value="SHORT">حتى ١٠ ساعات</option>
              <option value="MEDIUM">من ١٠ إلى ٣٠ ساعة</option>
            </select>
          </label>

          <button
            type="submit"
            className="editorial-button editorial-button--primary"
            disabled={loading || Boolean(error) || bootcamps.length === 0}
          >
            {loading ? "نحمّل البرامج…" : "اعرض ترشيحي"}
          </button>
        </form>

        <div className="programme-finder__results" aria-live="polite">
          {error ? (
            <div role="alert"><p>{error}</p><button type="button" onClick={onRetry}>إعادة المحاولة</button></div>
          ) : !loading && bootcamps.length === 0 ? (
            <p>لا توجد معسكرات منشورة حالياً. يمكنك استعراض بقية <Link to="/store/products">برامج إترا</Link>.</p>
          ) : results === null ? (
            <p className="programme-finder__prompt">
              لن نقترح برنامجاً لا يطابق هدفك أو أُغلق التسجيل فيه.
            </p>
          ) : results.length > 0 ? (
            <>
              <h3>الأنسب لإجاباتك</h3>
              <div className="programme-finder__cards">
                {results.map(({ bootcamp, reasons }) => (
                  <article
                    key={bootcamp.course.id}
                    className="programme-finder__card"
                  >
                    <p className="programme-finder__level">
                      ترشيح من الكتالوج الحالي
                    </p>
                    <h4>{bootcamp.course.title}</h4>
                    <ul>
                      {reasons.map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                    <Link to={`/bootcamps/${bootcamp.course.slug}`}>
                      افتح تفاصيل المعسكر ←
                    </Link>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <div className="programme-finder__empty">
              <h3>لا يوجد تطابق متاح الآن</h3>
              <p>
                لم نجد في الكتالوج الحالي برنامجاً يطابق الموضوع والمستوى والمدة
                التي اخترتها ويقبل التسجيل.
              </p>
              <div className="programme-finder__empty-actions">
                <button type="button" onClick={retry}>
                  غيّر إجاباتك
                </button>
                <Link to="/bootcamps">استعرض كل المعسكرات</Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
