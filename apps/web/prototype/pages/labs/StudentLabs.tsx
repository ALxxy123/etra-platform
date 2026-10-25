import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FAMILY_LABELS,
  KIND_LABELS,
  type PublicDefinition,
  type SubmissionPayload,
} from "@etra/guidance-labs/browser";
import {
  backendGet,
  backendPost,
  backendPut,
  backendErrorMessage,
} from "../../lib/backendClient";
import { FileWorkspace, LabExperience, downloadFile } from "./LabWorkspace";
import {
  STATUS_LABELS,
  type Track,
  type Attempt,
  type HistoryRow,
} from "./labTypes";
type Catalog = {
  tracks: Track[];
  labs: {
    id: string;
    trackId: string;
    version: number;
    definition: PublicDefinition;
  }[];
};
export function StudentGuidanceLabs() {
  const [catalog, setCatalog] = useState<Catalog>({ tracks: [], labs: [] }),
    [history, setHistory] = useState<HistoryRow[]>([]),
    [a, setA] = useState<Attempt>(),
    [payload, setPayload] = useState<SubmissionPayload>(),
    [family, setFamily] = useState("all"),
    [tab, setTab] = useState("catalog"),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(true),
    [confirm, setConfirm] = useState(false),
    [hint, setHint] = useState(0);
  const refresh = async () => {
    const [c, h] = await Promise.all([
      backendGet<Catalog>("/guidance-labs/catalog"),
      backendGet<HistoryRow[]>("/guidance-labs/attempts"),
    ]);
    setCatalog(c);
    setHistory(h);
  };
  useEffect(() => {
    void refresh()
      .catch((e) => setError(backendErrorMessage(e, "تعذر تحميل المختبرات")))
      .finally(() => setLoading(false));
  }, []);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(backendErrorMessage(e, "تعذر إتمام العملية"));
    } finally {
      setBusy(false);
    }
  };
  const open = (attempt: Attempt) => {
    setA(attempt);
    setPayload(attempt.payload);
    setDirty(false);
    setHint(0);
    setTab("work");
    setConfirm(false);
  };
  const save = async () => {
    if (!a || !payload) return;
    const next = await backendPut<Attempt>(`/guidance-labs/attempts/${a.id}`, {
      revision: a.revision,
      payload,
    });
    setA(next);
    setPayload(next.payload);
    setDirty(false);
    setNotice("حُفظت ملفاتك على الخادم.");
  };
  const update = (p: Partial<SubmissionPayload>) => {
    if (a?.status !== "draft" || !payload || busy) return;
    setPayload({ ...payload, ...p });
    setDirty(true);
    setConfirm(false);
  };
  const d = a?.definition,
    locked = a?.status !== "draft";
  return (
    <main className="guidance-labs" dir="rtl">
      <header className="gl-hero">
        <div>
          <small>إترا / رحلة تطبيقية</small>
          <h1>مختبراتي</h1>
          <p>تعلّم بالتجربة. نفّذ، سلّم، ثم طوّر عملك مع مرشدك.</p>
        </div>
        <div className="gl-tools">
          <Link className="gl-action" to="/student/guidance/playground">
            ▶ مساحة التنفيذ المباشر
          </Link>
          <button
            disabled={dirty || busy}
            aria-pressed={tab === "catalog"}
            onClick={() => setTab("catalog")}
          >
            مكتبة اللابات
          </button>
          <button
            disabled={dirty || busy}
            aria-pressed={tab === "history"}
            onClick={() => setTab("history")}
          >
            محاولاتي ونتائجي
          </button>
          {a && <button onClick={() => setTab("work")}>العمل الحالي</button>}
        </div>
      </header>
      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="gl-success" role="status">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">جارٍ تحميل مختبرات اشتراكك…</p>
      ) : tab === "catalog" ? (
        <>
          <div className="gl-filters">
            <button
              aria-pressed={family === "all"}
              onClick={() => setFamily("all")}
            >
              كل المسارات
            </button>
            {Object.entries(FAMILY_LABELS).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={family === id}
                onClick={() => setFamily(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="gl-catalog">
            <Link className="gl-labcard gl-network" to="/student/network-labs">
              <small>NETWORKS · محاكاة حالة حقيقية</small>
              <h2>مختبر الشبكات</h2>
              <p>VLAN وTrunk والمنافذ مع الطرفية والتقييم الخادمي.</p>
              <strong>فتح المختبر ↗</strong>
            </Link>
            {catalog.labs
              .filter((l) => family === "all" || l.definition.family === family)
              .map((l) => (
                <article className="gl-labcard" key={l.id}>
                  <small>
                    {FAMILY_LABELS[l.definition.family]} ·{" "}
                    <bdi>{KIND_LABELS[l.definition.kind]}</bdi>
                  </small>
                  <h2>{l.definition.title}</h2>
                  <p>{l.definition.description}</p>
                  <div className="gl-meta">
                    <span>
                      {l.definition.difficulty} · {l.definition.minutes} دقيقة
                    </span>
                    <bdi>v{l.version}</bdi>
                  </div>
                  <button
                    className="gl-primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () =>
                        open(
                          await backendPost<Attempt>(
                            "/guidance-labs/attempts",
                            { labId: l.id },
                          ),
                        ),
                      )
                    }
                  >
                    ابدأ المختبر ←
                  </button>
                </article>
              ))}
          </div>
          {!catalog.labs.length && (
            <section className="gl-empty">
              <h2>مكتبتك جاهزة لاستقبال اللابات</h2>
              <p>
                تظهر هنا اللابات التي ينشرها مرشد المسار المشترك فيه. لا تحتاج
                حساب Colab لمشاهدة الوصف أو تنزيل الملفات.
              </p>
              <Link to="/student/guidance">عرض إرشادي</Link>
            </section>
          )}
        </>
      ) : tab === "history" ? (
        <section className="gl-card">
          <h2>كل محاولة لها نسخة محفوظة</h2>
          <p>
            إتمام اللاب يظهر بعد مراجعة المرشد، ولا يُمنح بمجرد فتح الأداة
            الخارجية.
          </p>
          {history.map((h) => (
            <button
              className="gl-history"
              key={h.id}
              disabled={busy}
              onClick={() =>
                run(async () =>
                  open(
                    await backendGet<Attempt>(
                      `/guidance-labs/attempts/${h.id}`,
                    ),
                  ),
                )
              }
            >
              <strong>{h.title}</strong>
              <span>
                {STATUS_LABELS[h.status]} ·{" "}
                {h.score === null ? "لا توجد درجة بعد" : `${h.score}%`} ·{" "}
                <bdi>v{h.labVersion}</bdi>
              </span>
            </button>
          ))}
          {!history.length && <p>لم تبدأ أي محاولة بعد.</p>}
        </section>
      ) : a && d && payload ? (
        <>
          <div className="gl-workhead">
            <div>
              <small>
                {FAMILY_LABELS[d.family]} ·{" "}
                <bdi>
                  v{a.labVersion} / revision {a.revision}
                </bdi>
              </small>
              <h2>{d.title}</h2>
              <p>
                {STATUS_LABELS[a.status]}
                {dirty ? " · تعديلات غير محفوظة" : ""}
              </p>
            </div>
            <div className="gl-tools">
              {!locked && (
                <>
                  <button
                    className="gl-primary"
                    disabled={busy || !dirty}
                    onClick={() => run(save)}
                  >
                    حفظ العمل
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() => setConfirm(true)}
                  >
                    تسليم للمرشد
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () =>
                        open(
                          await backendGet<Attempt>(
                            `/guidance-labs/attempts/${a.id}`,
                          ),
                        ),
                      )
                    }
                  >
                    إعادة فتح المحفوظ
                  </button>
                </>
              )}
              {a.status === "changes_requested" && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      open(
                        await backendPost<Attempt>(
                          `/guidance-labs/attempts/${a.id}/revise`,
                          {},
                        ),
                      );
                      await refresh();
                    })
                  }
                >
                  ابدأ نسخة تعديل من تسليمي
                </button>
              )}
            </div>
          </div>
          {confirm && (
            <section className="gl-confirm" role="alert">
              <p>
                سيُقفل التسليم ويُرسل للمراجعة؛ لا تُمنح درجة تلقائيًا من
                المخرجات. هل تريد التسليم؟
              </p>
              <button
                className="gl-primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const next = await backendPost<Attempt>(
                      `/guidance-labs/attempts/${a.id}/submit`,
                      { revision: a.revision },
                    );
                    open(next);
                    await refresh();
                    setNotice("استلم الخادم عملك وثبّت نسخة للمراجعة.");
                  })
                }
              >
                تأكيد التسليم
              </button>
              <button onClick={() => setConfirm(false)}>إلغاء</button>
            </section>
          )}
          <div className="gl-workgrid">
            <aside className="gl-card">
              <h3>مهمتك</h3>
              <p>{d.description}</p>
              <ol>
                {d.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              <button
                disabled={hint >= d.hints.length}
                onClick={() => setHint(hint + 1)}
              >
                تلميح {hint}/{d.hints.length}
              </button>
              {d.hints.slice(0, hint).map((h, i) => (
                <p className="gl-note" key={i}>
                  {h}
                </p>
              ))}
              <h3>القالب والبيانات</h3>
              {d.starterFiles.map((f) => (
                <button key={f.name} onClick={() => downloadFile(f)}>
                  تنزيل <bdi>{f.name}</bdi>
                </button>
              ))}
              {d.resources.map((r) => (
                <a
                  key={r.url}
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {r.title} ↗
                </a>
              ))}
              <h3>كيف يقيّم المرشد؟</h3>
              {d.rubric.map((c) => (
                <div className="gl-rubric-mini" key={c.id}>
                  <strong>
                    {c.title} · {c.weight}
                  </strong>
                  <p>{c.description}</p>
                </div>
              ))}
              <p>الاجتياز من {d.passingScore}%.</p>
            </aside>
            <section className="gl-card">
              <h3>ملفات عملي</h3>
              <FileWorkspace
                files={payload.files}
                readonly={locked || busy}
                onChange={(files) => update({ files })}
              />
              <LabExperience
                key={a.id}
                definition={d}
                files={payload.files}
                onFilesChange={
                  locked ? undefined : (files) => update({ files })
                }
              />
              <div className="gl-form">
                <label>
                  روابط التسليم · رابط لكل سطر
                  <textarea
                    dir="ltr"
                    readOnly={locked || busy}
                    rows={3}
                    value={payload.links.join("\n")}
                    onChange={(e) =>
                      update({
                        links: e.target.value ? e.target.value.split("\n") : [],
                      })
                    }
                  />
                </label>
                <label>
                  شرح العمل والنتائج
                  <textarea
                    readOnly={locked || busy}
                    rows={6}
                    value={payload.notes}
                    onChange={(e) => update({ notes: e.target.value })}
                  />
                </label>
              </div>
            </section>
          </div>
          {a.review && (
            <section className="gl-result">
              <h2>
                {a.status === "changes_requested"
                  ? "ملاحظات التطوير"
                  : "نتيجة مراجعة المرشد"}
              </h2>
              <strong>
                {a.score}% {a.passed ? "· اجتياز ✓" : ""}
              </strong>
              <p>{a.review.feedback}</p>
              {a.review.criteria.map((c) => (
                <p key={c.id}>
                  {d.rubric.find((r) => r.id === c.id)?.title}: {c.points} ·{" "}
                  {c.comment}
                </p>
              ))}
            </section>
          )}
          {a.artifactHash && (
            <p className="gl-note">
              نسخة تسليم محفوظة · <bdi>{a.artifactHash.slice(0, 16)}</bdi> ·
              ليست إثباتًا لاستقلال الطالب عن المساعدة.
            </p>
          )}
        </>
      ) : null}
    </main>
  );
}
