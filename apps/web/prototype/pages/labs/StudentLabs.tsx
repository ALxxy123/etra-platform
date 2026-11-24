import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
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
import { DraftRecovery, useLabDraft } from "./useLabDraft";
import { Pagination, type LabPage } from "./Pagination";
import { useLabConfirm } from "./LabConfirm";
const validPayload = (raw: unknown): raw is SubmissionPayload => {
  const p = raw as SubmissionPayload | undefined;
  return (
    !!p &&
    typeof p.notes === "string" &&
    Array.isArray(p.links) &&
    p.links.every((v) => typeof v === "string") &&
    Array.isArray(p.files) &&
    p.files.every(
      (f) => typeof f.name === "string" && typeof f.content === "string",
    )
  );
};
import {
  STATUS_LABELS,
  type Track,
  type Attempt,
  type HistoryRow,
} from "./labTypes";
type Catalog = {
  tracks: Track[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  drafts: {
    id: string;
    labId: string;
    labVersion: number;
    createdAt: string;
  }[];
  labs: {
    id: string;
    trackId: string;
    version: number;
    definition: PublicDefinition;
  }[];
};
export function StudentGuidanceLabs() {
  const confirmAction = useLabConfirm();
  const [catalog, setCatalog] = useState<Catalog>({
      tracks: [],
      labs: [],
      drafts: [],
      total: 0,
      page: 1,
      pageSize: 12,
      totalPages: 0,
    }),
    [history, setHistory] = useState<HistoryRow[]>([]),
    [a, setA] = useState<Attempt>(),
    [family, setFamily] = useState("all"),
    [tab, setTab] = useState("catalog"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(true),
    [confirm, setConfirm] = useState(false),
    [hint, setHint] = useState(0);
  const [catalogPage, setCatalogPage] = useState(1),
    [historyPage, setHistoryPage] = useState(1),
    [historyMeta, setHistoryMeta] = useState({ total: 0, totalPages: 0 }),
    [historyFilter, setHistoryFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [editorShare, setEditorShare] = useState(55);
  const requestId = useRef(0),
    [params] = useSearchParams(),
    requestedAttempt = params.get("attemptId");
  const draft = useLabDraft<SubmissionPayload>(
    "student",
    async (id, revision, value) => {
      const next = await backendPut<Attempt>(`/guidance-labs/attempts/${id}`, {
        revision,
        payload: value,
      });
      setA((old) => (old?.id === id ? next : old));
      return { revision: next.revision, value: next.payload };
    },
    validPayload,
  );
  const payload = draft.value,
    dirty = draft.dirty;
  const refresh = useCallback(async () => {
    const request = ++requestId.current;
    const [c, h] = await Promise.all([
      backendGet<Catalog>(
        `/guidance-labs/catalog?paged=1&pageSize=12&page=${catalogPage}&family=${family}&q=${encodeURIComponent(search)}`,
      ),
      backendGet<LabPage<HistoryRow>>(
        `/guidance-labs/attempts?paged=1&pageSize=15&page=${historyPage}&${historyFilter === "archived" ? "archived=archived" : `archived=active&status=${historyFilter}`}`,
      ),
    ]);
    if (request !== requestId.current) return;
    setCatalog(c);
    setHistory(h.items);
    setHistoryMeta(h);
  }, [catalogPage, historyPage, family, historyFilter, search]);
  useEffect(() => {
    void refresh()
      .catch((e) => setError(backendErrorMessage(e, "تعذر تحميل المختبرات")))
      .finally(() => setLoading(false));
  }, [refresh]);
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
    draft.session.open(
      attempt.id,
      attempt.revision,
      attempt.payload,
      attempt.status === "draft" && !attempt.archivedAt,
    );
    setHint(0);
    setTab("work");
    setConfirm(false);
  };
  useEffect(() => {
    if (requestedAttempt)
      void backendGet<Attempt>(
        `/guidance-labs/attempts/${encodeURIComponent(requestedAttempt)}`,
      )
        .then(open)
        .catch((e) => setError(backendErrorMessage(e, "تعذر فتح المحاولة")));
    // The deep link is fetched once per URL, never on each local keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedAttempt]);
  const save = async () => {
    if (!a || !payload) return;
    await draft.session.save();
    setNotice("حُفظت ملفاتك على الخادم.");
  };
  const update = (p: Partial<SubmissionPayload>) => {
    if (a?.status !== "draft" || !payload || busy) return;
    draft.session.update({ ...payload, ...p });
    setConfirm(false);
  };
  const d = a?.definition,
    locked = a?.status !== "draft" || !!a?.archivedAt;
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
            <label>
              البحث في اللابات
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCatalogPage(1);
                }}
                placeholder="اسم اللاب"
              />
            </label>
            <button
              aria-pressed={family === "all"}
              onClick={() => {
                setFamily("all");
                setCatalogPage(1);
              }}
            >
              كل المسارات
            </button>
            {Object.entries(FAMILY_LABELS).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={family === id}
                onClick={() => {
                  setFamily(id);
                  setCatalogPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="gl-catalog">
            {family === "all" && (
              <Link
                className="gl-labcard gl-network"
                to="/student/network-labs/simulator"
              >
                <small>NETWORKS · محاكاة حالة حقيقية</small>
                <h2>مختبر الشبكات</h2>
                <p>VLAN وTrunk والمنافذ مع الطرفية والتقييم الخادمي.</p>
                <strong>فتح المختبر ↗</strong>
              </Link>
            )}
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
                  {catalog.drafts.find((d) => d.labId === l.id) && (
                    <small>
                      مسودتك المحفوظة على{" "}
                      <bdi>
                        v
                        {
                          catalog.drafts.find((d) => d.labId === l.id)!
                            .labVersion
                        }
                      </bdi>
                      ؛ تبقى بمعايير نسختها الأصلية.
                    </small>
                  )}
                  <button
                    className="gl-primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        open(
                          await backendPost<Attempt>(
                            "/guidance-labs/attempts",
                            { labId: l.id },
                          ),
                        );
                        await refresh();
                      })
                    }
                  >
                    {catalog.drafts.some((d) => d.labId === l.id)
                      ? "متابعة مسودتي ←"
                      : "ابدأ المختبر ←"}
                  </button>
                </article>
              ))}
          </div>
          <Pagination
            page={catalogPage}
            total={catalog.total}
            totalPages={catalog.totalPages}
            onPage={setCatalogPage}
            busy={busy}
          />
          {!catalog.labs.length && (
            <section className="gl-empty">
              <h2>
                {search || family !== "all"
                  ? "لا توجد لابات تطابق البحث"
                  : "مكتبتك جاهزة لاستقبال اللابات"}
              </h2>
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
          <label>
            حالة المحاولة
            <select
              value={historyFilter}
              onChange={(e) => {
                setHistoryFilter(e.target.value);
                setHistoryPage(1);
              }}
            >
              <option value="all">كل المحاولات النشطة</option>
              <option value="draft">مسوداتي</option>
              <option value="submitted">بانتظار المراجعة</option>
              <option value="reviewed">تمت المراجعة</option>
              <option value="changes_requested">مطلوب تعديل</option>
              <option value="archived">الأرشيف القابل للاستعادة</option>
            </select>
          </label>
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
              <small>
                {h.archivedAt ? "مؤرشفة · " : ""}
                {new Date(h.createdAt).toLocaleString("ar-SA")} ·{" "}
                <bdi>#{h.id.slice(0, 8)}</bdi>
              </small>
              <span>
                {STATUS_LABELS[h.status]} ·{" "}
                {h.score === null ? "لا توجد درجة بعد" : `${h.score}%`} ·{" "}
                <bdi>v{h.labVersion}</bdi>
              </span>
            </button>
          ))}
          {!history.length && <p>لم تبدأ أي محاولة بعد.</p>}
          <Pagination
            page={historyPage}
            total={historyMeta.total}
            totalPages={historyMeta.totalPages}
            onPage={setHistoryPage}
            busy={busy}
          />
        </section>
      ) : a && d && payload ? (
        <>
          <div className="gl-workhead gl-sticky-actions">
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
                    disabled={
                      busy ||
                      dirty ||
                      draft.saving ||
                      !!draft.recovery ||
                      a.canRequestReview === false
                    }
                    onClick={() => setConfirm(true)}
                  >
                    تسليم للمرشد
                  </button>
                  <button
                    disabled={busy}
                    onClick={async () => {
                      if (
                        (dirty || draft.recovery) &&
                        !(await confirmAction(
                          "استبدال تعديلاتك الحالية بنسخة الخادم؟ نزّل نسخة احتياطية إن كنت تحتاجها.",
                        ))
                      )
                        return;
                      void run(async () => {
                        const next = await backendGet<Attempt>(
                          `/guidance-labs/attempts/${a.id}`,
                        );
                        draft.session.forgetRecovery();
                        open(next);
                      });
                    }}
                  >
                    إعادة فتح المحفوظ
                  </button>
                  <button
                    disabled={busy || dirty || draft.saving || !!draft.recovery}
                    onClick={async () => {
                      if (
                        await confirmAction(
                          "أرشفة هذه المسودة دون حذف ملفاتها؟ يمكنك استعادتها من الأرشيف.",
                        )
                      )
                        void run(async () => {
                          open(
                            await backendPost<Attempt>(
                              `/guidance-labs/attempts/${a.id}/archive`,
                              { revision: draft.revision, archived: true },
                            ),
                          );
                          await refresh();
                        });
                    }}
                  >
                    أرشفة المسودة
                  </button>
                </>
              )}
              {a.status === "changes_requested" && (
                <button
                  disabled={busy || a.canRequestReview === false}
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
              {a.archivedAt && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      open(
                        await backendPost<Attempt>(
                          `/guidance-labs/attempts/${a.id}/archive`,
                          { revision: a.revision, archived: false },
                        ),
                      );
                      await refresh();
                    })
                  }
                >
                  استعادة المسودة المؤرشفة
                </button>
              )}
            </div>
          </div>
          {a.canRequestReview === false && (
            <p className="gl-note" role="status">
              خدمات مراجعة المرشد غير متاحة حاليًا لهذا الاشتراك. الوصول الإضافي
              للابات يتيح التدريب والحفظ والتصدير، ولا يشمل تسليمًا جديدًا
              للمراجعة. التسليمات السابقة ونتائجها محفوظة.
            </p>
          )}
          {!locked && <DraftRecovery draft={draft} />}
          {confirm && a.canRequestReview !== false && (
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
                      { revision: draft.revision },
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
              {d.prerequisites && (
                <>
                  <h4>قبل أن تبدأ</h4>
                  <ul>
                    {d.prerequisites.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </>
              )}
              {d.environmentNote && (
                <p className="gl-note">{d.environmentNote}</p>
              )}
              <p>{d.description}</p>
              <ol>
                {d.steps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
              {d.acceptanceCriteria && (
                <>
                  <h4>شروط قبول الحل</h4>
                  <ul>
                    {d.acceptanceCriteria.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </>
              )}
              {d.testCases && (
                <details open>
                  <summary>حالات تختبر بها حلك</summary>
                  <ol>
                    {d.testCases.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ol>
                </details>
              )}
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
            <section className="gl-card gl-working-area">
              <h3>ملفات عملي</h3>
              <label className="gl-layout-controls">
                نسبة مساحة المحرر
                <input
                  type="range"
                  min={35}
                  max={65}
                  value={editorShare}
                  onChange={(e) => setEditorShare(Number(e.target.value))}
                />
              </label>
              <div
                className="gl-execution-split"
                style={{
                  gridTemplateColumns: `minmax(0,${editorShare}fr) minmax(0,${100 - editorShare}fr)`,
                }}
              >
                <div>
                  <FileWorkspace
                    files={payload.files}
                    readonly={locked || busy || !!draft.recovery}
                    onChange={(files) => update({ files })}
                  />
                </div>
                <div>
                  <LabExperience
                    key={a.id}
                    definition={d}
                    files={payload.files}
                    onFilesChange={
                      locked ? undefined : (files) => update({ files })
                    }
                  />
                </div>
              </div>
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
