import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Check, Search } from "lucide-react";
import type { Bootcamp } from "../../lib/bootcamps";
import { bootcampCover } from "../../lib/bootcampMedia";
import {
  hasKnownDuration,
  recommendProgrammes,
  topicSuggestions,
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

const LEVELS = [
  { value: "BEGINNER", label: "مبتدئ" },
  { value: "INTERMEDIATE", label: "متوسط" },
  { value: "ADVANCED", label: "متقدم" },
] as const;

const DURATIONS: { value: ProgrammeDuration; label: string }[] = [
  { value: "ANY", label: "لا تهمني المدة" },
  { value: "SHORT", label: "حتى ١٠ ساعات" },
  { value: "MEDIUM", label: "من ١٠ إلى ٣٠ ساعة" },
];

export function ProgrammeFinder({ bootcamps, loading, error, onRetry }: ProgrammeFinderProps) {
  const [goal, setGoal] = useState("");
  const [level, setLevel] = useState("BEGINNER");
  const [duration, setDuration] = useState<ProgrammeDuration>("ANY");
  const [submitted, setSubmitted] = useState<ProgrammePreferences | null>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  const results = submitted ? recommendProgrammes(bootcamps, submitted) : null;
  const suggestions = topicSuggestions(bootcamps);
  // سؤال المدة يُطرح حين يعرف الكتالوج مدةً فعلاً — وإلا فكل جواب غير «لا
  // تهمني» ينتهي بـ«لا تطابق» مهما كان الموضوع صحيحاً.
  const askDuration = hasKnownDuration(bootcamps);
  const unavailable = loading || Boolean(error) || bootcamps.length === 0;

  /*
   * موضوعٌ موجود بمستوى آخر ليس «لا تطابق»: نقول أين يوجد ونعرض التبديل،
   * بدل أن يظنّ الزائر أن المنصة لا تقدّم ما سأل عنه.
   */
  const otherLevels =
    submitted && results?.length === 0
      ? LEVELS.filter(
          (option) =>
            option.value !== submitted.level &&
            recommendProgrammes(bootcamps, { ...submitted, level: option.value })
              .length > 0,
        )
      : [];

  useEffect(() => {
    if (submitted) resultsRef.current?.focus({ preventScroll: false });
  }, [submitted]);

  function update<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setSubmitted(null);
    };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted({ goal, level, duration: askDuration ? duration : "ANY" });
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
            {askDuration
              ? "ثلاث إجابات تقرّبك من المعسكر المناسب"
              : "إجابتان تقرّبانك من المعسكر المناسب"}
          </h2>
          <p>
            نطابق إجاباتك مع المعسكرات المنشورة والمتاحة للتسجيل الآن، ونوضح
            سبب كل ترشيح.
          </p>
          <ul className="programme-finder__promises">
            <li>
              <Check aria-hidden size={16} strokeWidth={2.4} />
              من المعسكرات المفتوحة للتسجيل فقط
            </li>
            <li>
              <Check aria-hidden size={16} strokeWidth={2.4} />
              لا نقترح ما لا يطابق هدفك ومستواك
            </li>
          </ul>
        </div>

        <form className="programme-finder__form" onSubmit={submit}>
          <div className="programme-finder__field">
            <label htmlFor="programme-goal" className="programme-finder__question">
              <span className="programme-finder__step">١.</span> ما الذي تريد تعلّمه؟
            </label>
            <div className="programme-finder__search">
              <Search aria-hidden size={18} strokeWidth={2} />
              <input
                id="programme-goal"
                value={goal}
                onChange={(event) => update(setGoal)(event.target.value)}
                placeholder={suggestions[0] ? `مثال: ${suggestions[0]}` : "اكتب موضوعاً"}
                autoComplete="off"
                required
              />
            </div>
            {suggestions.length > 0 ? (
              <div className="programme-finder__chips" aria-label="مواضيع من المعسكرات المتاحة">
                {suggestions.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    aria-pressed={goal === topic}
                    onClick={() => update(setGoal)(topic)}
                  >
                    {topic}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <fieldset className="programme-finder__field">
            <legend className="programme-finder__question">
              <span className="programme-finder__step">٢.</span> ما مستواك الحالي؟
            </legend>
            <div className="programme-finder__segmented">
              {LEVELS.map((option) => (
                <label key={option.value}>
                  <input
                    type="radio"
                    name="programme-level"
                    value={option.value}
                    checked={level === option.value}
                    onChange={() => update(setLevel)(option.value)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {askDuration ? (
            <fieldset className="programme-finder__field">
              <legend className="programme-finder__question">
                <span className="programme-finder__step">٣.</span> ما المدة الإجمالية التي تناسبك؟
              </legend>
              <div className="programme-finder__segmented">
                {DURATIONS.map((option) => (
                  <label key={option.value}>
                    <input
                      type="radio"
                      name="programme-duration"
                      value={option.value}
                      checked={duration === option.value}
                      onChange={() => update(setDuration)(option.value)}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}

          <button
            type="submit"
            className="editorial-button editorial-button--primary programme-finder__submit"
            disabled={unavailable}
          >
            {loading ? "نحمّل البرامج…" : "اعرض ترشيحي"}
            {loading ? null : <ArrowLeft aria-hidden size={18} strokeWidth={2} />}
          </button>
        </form>

        <div className="programme-finder__results" aria-live="polite">
          {error ? (
            <div className="programme-finder__empty" role="alert">
              <p>{error}</p>
              <div className="programme-finder__empty-actions">
                <button type="button" onClick={onRetry}>
                  إعادة المحاولة
                </button>
              </div>
            </div>
          ) : !loading && bootcamps.length === 0 ? (
            <p className="programme-finder__note">
              لا توجد معسكرات منشورة حالياً. يمكنك استعراض بقية{" "}
              <Link to="/store/products">برامج إترا</Link>.
            </p>
          ) : results === null ? null : results.length > 0 ? (
            <>
              <h3 ref={resultsRef} tabIndex={-1}>
                الأنسب لإجاباتك
              </h3>
              <div className="programme-finder__cards">
                {results.map(({ bootcamp, reasons }) => {
                  const cover = bootcampCover(bootcamp);
                  return (
                    <article key={bootcamp.course.id} className="programme-finder__card">
                      <img
                        className={cover.isUploaded ? "" : "is-curated"}
                        src={cover.src}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        width={640}
                        height={400}
                      />
                      <div className="programme-finder__card-body">
                        <h4>{bootcamp.course.title}</h4>
                        <ul>
                          {reasons.map((reason) => (
                            <li key={reason}>
                              <Check aria-hidden size={15} strokeWidth={2.4} />
                              {reason}
                            </li>
                          ))}
                        </ul>
                        <Link to={`/bootcamps/${bootcamp.course.slug}`}>
                          افتح تفاصيل المعسكر
                          <ArrowLeft aria-hidden size={16} strokeWidth={2} />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="programme-finder__empty">
              <h3 ref={resultsRef} tabIndex={-1}>
                لا يوجد تطابق متاح الآن
              </h3>
              <p>
                {otherLevels.length > 0
                  ? `يوجد معسكر بهذا الموضوع لمستوى ${otherLevels.map((o) => o.label).join(" أو ")}، لا لمستوى ${LEVELS.find((o) => o.value === submitted?.level)?.label ?? ""}.`
                  : "لم نجد في الكتالوج الحالي برنامجاً يطابق الموضوع والمستوى والمدة التي اخترتها ويقبل التسجيل."}
              </p>
              <div className="programme-finder__empty-actions">
                {otherLevels.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className="is-primary"
                    onClick={() => {
                      setLevel(option.value);
                      setSubmitted(submitted ? { ...submitted, level: option.value } : null);
                    }}
                  >
                    اعرض معسكرات مستوى {option.label}
                  </button>
                ))}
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
