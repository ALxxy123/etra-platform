import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DraftRecovery, useLabDraft } from "./useLabDraft";
import { Pagination, type LabPage } from "./Pagination";
import { useLabConfirm } from "./LabConfirm";
import {
  definitionSchema,
  teachingChecks,
  frameworkAvailable,
  FAMILY_LABELS,
  type LabDefinition,
} from "@etra/guidance-labs/browser";
import {
  backendGet,
  backendPost,
  backendPut,
  backendErrorMessage,
} from "../../lib/backendClient";
import { DefinitionEditor } from "./DefinitionEditor";
import { FileWorkspace, LabExperience, downloadFile } from "./LabWorkspace";
import {
  STATUS_LABELS,
  type Track,
  type LabRow,
  type Attempt,
} from "./labTypes";
type Template = { id: string; definition: LabDefinition };
const validDefinitionDraft = (raw: unknown): raw is LabDefinition => {
  const d = raw as LabDefinition | undefined;
  return (
    !!d &&
    typeof d.title === "string" &&
    typeof d.description === "string" &&
    Array.isArray(d.steps) &&
    Array.isArray(d.starterFiles) &&
    Array.isArray(d.solutionFiles) &&
    Array.isArray(d.rubric) &&
    !!d.submission &&
    typeof d.solution === "string" &&
    Array.isArray(d.objectives) &&
    Array.isArray(d.resources) &&
    Array.isArray(d.hints)
  );
};
type ReviewCard = {
  id: string;
  title: string;
  status: Attempt["status"];
  score: number | null;
  student: { id: string; name: string };
  labVersion: number;
  trackId?: string;
};
function AssignmentPanel({ onSaved }: { onSaved: () => void }) {
  const [options, setOptions] = useState<{
      tracks: Track[];
      mentors: { id: string; fullName: string }[];
      assignments: { trackId: string; mentorId: string }[];
    }>({ tracks: [], mentors: [], assignments: [] }),
    [trackId, setTrackId] = useState(""),
    [mentorId, setMentorId] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const load = () =>
    backendGet<typeof options>("/guidance-labs/studio/assignment-options")
      .then(setOptions)
      .catch((e) => setError(backendErrorMessage(e, "تعذر تحميل الإسناد")));
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    setMentorId(
      options.assignments.find((a) => a.trackId === trackId)?.mentorId ?? "",
    );
  }, [trackId, options]);
  return (
    <section className="gl-card">
      <h2>إسناد تأليف لابات المسار</h2>
      <p className="gl-note">
        الإسناد هنا لتأليف محتوى المسار. يراجع تسليم الطالب مرشده المعيّن في
        اشتراك الإرشاد، وتنتقل المراجعة معه عند تغيير المرشد. الشبكات لها إسناد
        تأليف مستقل.
      </p>
      <div className="gl-grid">
        <label>
          المسار
          <select value={trackId} onChange={(e) => setTrackId(e.target.value)}>
            <option value="">اختر المسار</option>
            {options.tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} · {FAMILY_LABELS[t.family]}
              </option>
            ))}
          </select>
        </label>
        <label>
          المرشد
          <select
            value={mentorId}
            onChange={(e) => setMentorId(e.target.value)}
          >
            <option value="">دون إسناد / سحب الإسناد</option>
            {options.mentors.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </select>
        </label>
        <button
          className="gl-primary"
          disabled={!trackId || busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await backendPut(
                `/guidance-labs/studio/tracks/${trackId}/assignment`,
                { mentorId: mentorId || null },
              );
              await load();
              onSaved();
            } catch (e) {
              setError(backendErrorMessage(e, "تعذر الإسناد"));
            } finally {
              setBusy(false);
            }
          }}
        >
          حفظ الإسناد
        </button>
      </div>
      {error && (
        <p className="gl-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
function ReviewEditor({
  attempt: a,
  onReviewed,
  onDirty,
  busy,
}: {
  attempt: Attempt;
  onReviewed: (data: unknown) => void;
  onDirty: (dirty: boolean) => void;
  busy: boolean;
}) {
  const [criteria, setCriteria] = useState(
      a.definition.rubric.map((c) => ({
        id: c.id,
        points: a.review?.criteria.find((r) => r.id === c.id)?.points ?? 0,
        comment: a.review?.criteria.find((r) => r.id === c.id)?.comment ?? "",
      })),
    ),
    [feedback, setFeedback] = useState(a.review?.feedback ?? "");
  const edited =
    a.status === "submitted" &&
    (feedback !== (a.review?.feedback ?? "") ||
      criteria.some((c) => {
        const saved = a.review?.criteria.find((r) => r.id === c.id);
        return (
          c.points !== (saved?.points ?? 0) ||
          c.comment !== (saved?.comment ?? "")
        );
      }));
  useEffect(() => {
    onDirty(edited);
  }, [edited, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  return (
    <section className="gl-review-detail">
      <div className="gl-workhead">
        <div>
          <h2>{a.definition.title}</h2>
          <p>
            {STATUS_LABELS[a.status]} · <bdi>v{a.labVersion}</bdi>
          </p>
        </div>
        <span className={a.integrity ? "gl-success" : "gl-error"}>
          {a.integrity
            ? "نسخة التسليم متسقة ✓"
            : "نسخة غير متسقة؛ التقييم ممنوع"}
        </span>
      </div>
      <h3>ملفات الطالب</h3>
      <FileWorkspace readonly files={a.payload.files} onChange={() => {}} />
      <h3>شرح الطالب</h3>
      <p className="gl-preserve">{a.payload.notes || "لا يوجد شرح"}</p>
      {a.payload.links.map((link, i) => (
        <a key={i} href={link} target="_blank" rel="noopener noreferrer">
          <bdi>{link}</bdi> ↗
        </a>
      ))}
      <LabExperience definition={a.definition} files={a.payload.files} />
      <details>
        <summary>الحل المرجعي الخاص بهذه النسخة</summary>
        <p className="gl-preserve">{a.solution}</p>
        <FileWorkspace
          readonly
          files={a.solutionFiles ?? []}
          onChange={() => {}}
        />
      </details>
      <h3>مراجعة وفق المعايير</h3>
      {a.definition.rubric.map((c, i) => (
        <div className="gl-criterion" key={c.id}>
          <strong>
            {c.title} · الحد {c.weight}
          </strong>
          <p>{c.description}</p>
          <div className="gl-grid">
            <label>
              نقاط {c.title}
              <input
                type="number"
                min={0}
                max={c.weight}
                value={criteria[i]?.points ?? 0}
                disabled={busy || a.status !== "submitted" || !a.integrity}
                onChange={(e) =>
                  setCriteria(
                    criteria.map((v, n) =>
                      n === i ? { ...v, points: Number(e.target.value) } : v,
                    ),
                  )
                }
              />
            </label>
            <label>
              ملاحظة المعيار
              <textarea
                rows={2}
                value={criteria[i]?.comment ?? ""}
                disabled={busy || a.status !== "submitted"}
                onChange={(e) =>
                  setCriteria(
                    criteria.map((v, n) =>
                      n === i ? { ...v, comment: e.target.value } : v,
                    ),
                  )
                }
              />
            </label>
          </div>
        </div>
      ))}
      <div className="gl-form">
        <label>
          ملاحظات المرشد للطالب
          <textarea
            rows={5}
            value={feedback}
            disabled={busy || a.status !== "submitted"}
            onChange={(e) => setFeedback(e.target.value)}
          />
        </label>
      </div>
      <p className="gl-note">
        المجموع المبدئي {criteria.reduce((n, c) => n + c.points, 0)} / 100؛
        الخادم يتحقق من الأوزان ويحتسب الدرجة. لا تغيّر نتيجة بعد اعتمادها؛ طلب
        التعديل ينشئ تسليمًا جديدًا.
      </p>
      <div className="gl-tools">
        {edited && (
          <button
            onClick={() =>
              downloadFile({
                name: "etra-review-draft.json",
                content: JSON.stringify(
                  { attemptId: a.id, revision: a.revision, feedback, criteria },
                  null,
                  2,
                ),
              })
            }
          >
            تنزيل مسودة المراجعة
          </button>
        )}
        {a.status === "submitted" &&
          ["reviewed", "changes_requested"].map((verdict) => (
            <button
              key={verdict}
              className={verdict === "reviewed" ? "gl-primary" : ""}
              disabled={busy || !a.integrity || feedback.trim().length < 10}
              onClick={() =>
                onReviewed({
                  revision: a.revision,
                  verdict,
                  feedback,
                  criteria,
                })
              }
            >
              {verdict === "reviewed"
                ? "اعتماد المراجعة"
                : "طلب تعديل وإعادة تسليم"}
            </button>
          ))}
      </div>
    </section>
  );
}
export function GuidanceLabStudio({ admin = false }: { admin?: boolean }) {
  const confirmAction = useLabConfirm();
  const [reviewDirty, setReviewDirty] = useState(false);
  const [labSearch, setLabSearch] = useState("");
  const [params] = useSearchParams();
  const [tracks, setTracks] = useState<Track[]>([]),
    [trackId, setTrackId] = useState(params.get("trackId") ?? ""),
    [templates, setTemplates] = useState<Template[]>([]),
    [templateId, setTemplateId] = useState(""),
    [rows, setRows] = useState<LabRow[]>([]),
    [row, setRow] = useState<LabRow>(),
    [panel, setPanel] = useState(
      params.get("panel") === "reviews" ? "reviews" : "labs",
    ),
    [reviews, setReviews] = useState<ReviewCard[]>([]),
    [review, setReview] = useState<Attempt>(),
    [audits, setAudits] = useState<
      { id: string; action: string; createdAt: string }[]
    >([]),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const draft = useLabDraft<LabDefinition>(
    "mentor",
    async (id, revision, value) => {
      const parsed = definitionSchema.parse(value);
      const next = await backendPut<LabRow & { draft: LabDefinition }>(
        `/guidance-labs/studio/labs/${id}`,
        { revision, definition: parsed },
      );
      setRow((old) => (old?.id === id ? next : old));
      return { revision: next.revision, value: next.draft };
    },
    validDefinitionDraft,
    reviewDirty,
  );
  const d = draft.value,
    dirty = draft.dirty || reviewDirty;
  const [mentorTested, setMentorTested] = useState(false);
  useEffect(() => {
    setMentorTested(false);
  }, [draft.revision, draft.version]);
  const publishChecks = d ? teachingChecks(d) : [];
  const [reviewPage, setReviewPage] = useState(1),
    [reviewFilter, setReviewFilter] = useState("submitted"),
    [reviewSearch, setReviewSearch] = useState(""),
    [reviewMeta, setReviewMeta] = useState({ total: 0, totalPages: 0 });
  const reviewRequest = useRef(0),
    openedReviewLink = useRef("");
  const loadReviews = useCallback(async () => {
    if (
      !trackId ||
      (trackId !== "all" && !tracks.some((t) => t.id === trackId))
    )
      return;
    const request = ++reviewRequest.current;
    const result = await backendGet<LabPage<ReviewCard>>(
      `/guidance-labs/studio/${trackId === "all" ? "reviews" : `tracks/${trackId}/reviews`}?paged=1&pageSize=15&page=${reviewPage}&status=${reviewFilter}&q=${encodeURIComponent(reviewSearch)}`,
    );
    if (request !== reviewRequest.current) return;
    setReviews(result.items);
    setReviewMeta(result);
  }, [trackId, tracks, reviewPage, reviewFilter, reviewSearch]);
  useEffect(() => {
    if (panel === "reviews")
      void loadReviews().catch((e) =>
        setError(backendErrorMessage(e, "تعذر تحميل التسليمات")),
      );
  }, [panel, loadReviews]);
  useEffect(() => {
    const id = params.get("attemptId");
    if (
      !id ||
      openedReviewLink.current === id ||
      !tracks.some((t) => t.id === trackId)
    )
      return;
    openedReviewLink.current = id;
    void backendGet<Attempt>(
      `/guidance-labs/studio/reviews/${encodeURIComponent(id)}`,
    )
      .then((r) => {
        setReview(r);
        setPanel("reviews");
      })
      .catch((e) => setError(backendErrorMessage(e, "تعذر فتح التسليم")));
  }, [params, tracks, trackId]);
  const access = async () => {
    const a = await backendGet<{ tracks: Track[] }>(
      "/guidance-labs/studio/access",
    );
    setTracks(a.tracks);
    setTrackId((current) =>
      (current === "all" && params.get("panel") === "reviews") ||
      a.tracks.some((t) => t.id === current)
        ? current
        : (a.tracks[0]?.id ?? ""),
    );
    if (!a.tracks.some((t) => t.canAuthor)) setPanel("reviews");
    if (a.tracks.some((t) => t.canAuthor))
      setTemplates(
        await backendGet<Template[]>("/guidance-labs/studio/templates"),
      );
  };
  useEffect(() => {
    void access()
      .catch((e) => setError(backendErrorMessage(e, "تعذر تحميل المساحة")))
      .finally(() => setLoading(false));
  }, []);
  const reload = async () => {
    if (!trackId || !tracks.some((t) => t.id === trackId && t.canAuthor))
      return;
    setRows(
      await backendGet<LabRow[]>(
        `/guidance-labs/studio/tracks/${trackId}/labs`,
      ),
    );
  };
  const track = tracks.find((t) => t.id === trackId),
    available = templates.filter(
      (t) =>
        t.definition.family === track?.family &&
        (t.definition.kind !== "web" ||
          frameworkAvailable(t.definition.framework)),
    ),
    selectedTemplate =
      available.find((t) => t.id === templateId) ?? available[0];
  useEffect(() => {
    setRow(undefined);
    draft.session.close();
    setReview(undefined);
    setReviews([]);
    setPanel((current) =>
      current === "reviews" || !tracks.find((t) => t.id === trackId)?.canAuthor
        ? "reviews"
        : "labs",
    );
    setReviewPage(1);
    if (trackId && trackId !== "all")
      void reload().catch((e) =>
        setError(backendErrorMessage(e, "تعذر تحميل اللابات")),
      );
  }, [trackId, tracks]);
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
  const open = async (id: string) => {
    const next = await backendGet<LabRow & { draft: LabDefinition }>(
      `/guidance-labs/studio/labs/${id}`,
    );
    setRow(next);
    draft.session.open(next.id, next.revision, next.draft);
    setPanel("labs");
  };
  const save = async () => {
    if (!row || !d) return;
    const parsed = definitionSchema.safeParse(d);
    if (!parsed.success)
      throw new Error(
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("، "),
      );
    await draft.session.save();
    await reload();
    setNotice("حُفظت المسودة. لا تتغير النسخة المنشورة حتى النشر مجددًا.");
  };
  return (
    <main className="guidance-labs" dir="rtl">
      <header className="gl-hero">
        <div>
          <small>إترا / مساحة {admin ? "إدارة الإرشاد" : "المرشد"}</small>
          <h1>استوديو لابات الإرشاد</h1>
          <p>
            حوّل الخبرة إلى تجربة: قالب واضح، تنفيذ عملي، ومراجعة تُطوّر الطالب.
          </p>
        </div>
        <div className="gl-tools">
          <button
            aria-pressed={panel === "labs"}
            disabled={busy || reviewDirty || !tracks.some((t) => t.canAuthor)}
            onClick={() => {
              setPanel("labs");
              if (!tracks.find((t) => t.id === trackId)?.canAuthor)
                setTrackId(tracks.find((t) => t.canAuthor)?.id ?? "");
            }}
          >
            تأليف اللابات
          </button>
          <button
            disabled={!trackId || busy || dirty}
            aria-pressed={panel === "reviews"}
            onClick={() =>
              run(async () => {
                setPanel("reviews");
                setReviewPage(1);
                setReview(undefined);
              })
            }
          >
            تسليمات الطلاب
          </button>
          <button
            disabled={!track?.canAuthor || busy || dirty}
            onClick={() =>
              run(async () => {
                setAudits(
                  await backendGet(
                    `/guidance-labs/studio/tracks/${trackId}/audit`,
                  ),
                );
                setPanel("audit");
              })
            }
          >
            سجل التعديلات
          </button>
        </div>
      </header>
      {admin && (
        <AssignmentPanel
          onSaved={() => {
            void access();
            setNotice("حُفظ إسناد المسار.");
          }}
        />
      )}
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
        <p role="status">جارٍ التحقق من الإسناد…</p>
      ) : !tracks.length ? (
        <section className="gl-empty">
          <h2>بانتظار إسناد مسار إرشاد</h2>
          <p>
            تظهر مراجعات طلابك بعد تعيينك مرشدًا لهم. ويحتاج تأليف لابات المسار
            إلى إسناد مستقل من الإدارة. الشبكات لها مساحتها المستقلة.
          </p>
          <Link
            to={
              admin
                ? "/admin/guidance/network-labs"
                : "/mentor/guidance/network-labs"
            }
          >
            مساحة مختبرات الشبكات
          </Link>
        </section>
      ) : (
        <div className="gl-studio-grid">
          <aside className="gl-sidebar">
            <label>
              مسار الإرشاد
              <select
                value={trackId}
                disabled={dirty || busy}
                onChange={(e) => setTrackId(e.target.value)}
              >
                {panel === "reviews" && (
                  <option value="all">كل المسارات المسندة إليّ</option>
                )}
                {tracks
                  .filter((t) => panel === "reviews" || t.canAuthor)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} · {FAMILY_LABELS[t.family]}
                    </option>
                  ))}
              </select>
            </label>
            {panel !== "reviews" ? (
              <>
                <h3>قوالب البداية</h3>
                <label>
                  اختر نموذجًا
                  <select
                    value={selectedTemplate?.id ?? ""}
                    disabled={dirty || busy}
                    onChange={(e) => setTemplateId(e.target.value)}
                  >
                    {available.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.definition.title}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="gl-primary"
                  disabled={busy || dirty || !selectedTemplate}
                  onClick={() =>
                    run(async () => {
                      if (!selectedTemplate) return;
                      const next = await backendPost<LabRow>(
                        `/guidance-labs/studio/tracks/${trackId}/labs`,
                        selectedTemplate.definition,
                      );
                      await reload();
                      await open(next.id);
                      setNotice(
                        "أُنشئ لاب من قالب قابل للتعديل؛ راجعه قبل النشر.",
                      );
                    })
                  }
                >
                  + إنشاء لاب
                </button>
                <h3>مكتبة المسار</h3>
                <input
                  type="search"
                  aria-label="بحث في لابات المسار"
                  placeholder="ابحث عن لاب…"
                  value={labSearch}
                  onChange={(e) => setLabSearch(e.target.value)}
                />
                <div className="gl-lab-list">
                  {rows
                    .filter((r) =>
                      r.title.toLowerCase().includes(labSearch.toLowerCase()),
                    )
                    .map((r) => (
                      <button
                        className="gl-history"
                        aria-pressed={r.id === row?.id}
                        disabled={busy || dirty}
                        key={r.id}
                        onClick={() => run(() => open(r.id))}
                      >
                        <strong>{r.title}</strong>
                        <small>
                          {r.publishedAt ? "منشور" : "مسودة"} ·{" "}
                          <bdi>v{r.version}</bdi>
                        </small>
                      </button>
                    ))}
                </div>
                <p className="gl-note">
                  احفظ التعديلات أو أعد فتح المحفوظ قبل الانتقال. المحاولات
                  السابقة تحتفظ بنسخها ومعاييرها.
                </p>
              </>
            ) : (
              <p className="gl-note">
                هنا تسليمات طلاب الإرشاد المعيّنين لك فقط. اختر تسليمًا لقراءة
                المصدر ثم راجع المعايير. الملاحظات لا تُعتمد إلا عند إرسال
                المراجعة، ويمكن تنزيل مسودتها.
              </p>
            )}
          </aside>
          <section className="gl-card gl-studio-main">
            {panel === "audit" ? (
              <>
                <h2>سجل التأليف والنشر</h2>
                {audits.map((e) => (
                  <p key={e.id}>
                    <bdi>{e.action}</bdi> ·{" "}
                    {new Date(e.createdAt).toLocaleString("ar-SA")}
                  </p>
                ))}
              </>
            ) : panel === "reviews" ? (
              <>
                <h2>تسليمات المسار</h2>
                <div className="gl-tools">
                  <label>
                    حالة التسليم
                    <select
                      value={reviewFilter}
                      onChange={(e) => {
                        setReviewFilter(e.target.value);
                        setReviewPage(1);
                      }}
                    >
                      <option value="submitted">بانتظار المراجعة</option>
                      <option value="all">كل التسليمات</option>
                      <option value="reviewed">تمت المراجعة</option>
                      <option value="changes_requested">مطلوب تعديل</option>
                    </select>
                  </label>
                  <label>
                    بحث بعنوان اللاب
                    <input
                      type="search"
                      value={reviewSearch}
                      onChange={(e) => {
                        setReviewSearch(e.target.value);
                        setReviewPage(1);
                      }}
                    />
                  </label>
                </div>
                <div className="gl-reviewlist">
                  {reviews.map((r) => (
                    <button
                      className="gl-history"
                      key={r.id}
                      disabled={busy || reviewDirty}
                      onClick={() =>
                        run(async () =>
                          setReview(
                            await backendGet<Attempt>(
                              `/guidance-labs/studio/reviews/${r.id}`,
                            ),
                          ),
                        )
                      }
                    >
                      <strong>
                        {r.student.name} · {r.title}
                      </strong>
                      <span>
                        {STATUS_LABELS[r.status]} ·{" "}
                        {r.score === null ? "لم يُقيّم" : r.score + "%"} ·{" "}
                        <bdi>v{r.labVersion}</bdi>
                      </span>
                    </button>
                  ))}
                </div>
                <Pagination
                  page={reviewPage}
                  total={reviewMeta.total}
                  totalPages={reviewMeta.totalPages}
                  onPage={setReviewPage}
                  busy={busy}
                />
                {!reviews.length && (
                  <p className="gl-note">
                    لا يوجد تسليم بعد. تظهر هنا الأعمال المسلّمة فقط، لا مسودات
                    الطلاب.
                  </p>
                )}
                {review && (
                  <ReviewEditor
                    key={review.id}
                    attempt={review}
                    onDirty={setReviewDirty}
                    busy={busy}
                    onReviewed={(raw) =>
                      run(async () => {
                        setReview(
                          await backendPost<Attempt>(
                            `/guidance-labs/studio/reviews/${review.id}`,
                            raw,
                          ),
                        );
                        await loadReviews();
                        setNotice(
                          "حُفظت المراجعة والنتيجة على الخادم وأصبحت متاحة للطالب.",
                        );
                      })
                    }
                  />
                )}
              </>
            ) : row && d ? (
              <>
                <div className="gl-workhead">
                  <div>
                    <h2>{d.title}</h2>
                    <small>
                      {dirty ? "تعديلات غير محفوظة" : "مسودة محفوظة"} ·{" "}
                      {row.publishedAt ? `منشور v${row.version}` : "غير منشور"}
                    </small>
                  </div>
                </div>
                <details className="gl-note" open>
                  <summary>قائمة اعتماد اللاب قبل النشر</summary>
                  <ul>
                    {publishChecks.map((c) => (
                      <li key={c.label}>
                        {c.passed ? "✓" : "○"} {c.label}
                      </li>
                    ))}
                  </ul>
                  <label className="gl-check">
                    <input
                      type="checkbox"
                      checked={mentorTested}
                      disabled={dirty || draft.saving}
                      onChange={(e) => setMentorTested(e.target.checked)}
                    />
                    راجعت نسخة الطالب وجرّبت المطلوب وحالاته في البيئة المحددة
                    لهذه النسخة المحفوظة. هذا إقرار مني، وليس فحصًا آليًا للحل.
                  </label>
                </details>
                <div className="gl-tools gl-sticky-actions">
                  <DraftRecovery draft={draft} />
                  <button
                    className="gl-primary"
                    disabled={busy || !dirty}
                    onClick={() => run(save)}
                  >
                    حفظ المسودة
                  </button>
                  <button
                    disabled={busy || dirty || draft.saving || !!draft.recovery}
                    onClick={() =>
                      run(async () => {
                        const check = await backendPost<{
                          notice: string;
                          valid: boolean;
                          checks: { label: string; passed: boolean }[];
                        }>(`/guidance-labs/studio/labs/${row.id}/readiness`, {
                          revision: row.revision,
                        });
                        setNotice(
                          (check.valid
                            ? "اكتملت قائمة الجاهزية. "
                            : "نواقص: " +
                              check.checks
                                .filter((c) => !c.passed)
                                .map((c) => c.label)
                                .join("، ") +
                              ". ") + check.notice,
                        );
                      })
                    }
                  >
                    فحص الجاهزية
                  </button>
                  <button
                    disabled={
                      busy ||
                      dirty ||
                      draft.saving ||
                      !!draft.recovery ||
                      !mentorTested ||
                      publishChecks.some((c) => !c.passed) ||
                      (d.kind === "web" && !frameworkAvailable(d.framework))
                    }
                    onClick={() =>
                      run(async () => {
                        const next = await backendPost<
                          LabRow & { draft: LabDefinition }
                        >(`/guidance-labs/studio/labs/${row.id}/publish`, {
                          revision: row.revision,
                        });
                        setRow(next);
                        draft.session.open(next.id, next.revision, next.draft);
                        await reload();
                        setNotice(
                          "نُشرت نسخة للمشتركين في المسار. لا تتغير المحاولات السابقة.",
                        );
                      })
                    }
                  >
                    نشر للطلاب
                  </button>
                  {row.publishedAt && (
                    <button
                      disabled={
                        busy || dirty || draft.saving || !!draft.recovery
                      }
                      onClick={() =>
                        run(async () => {
                          const next = await backendPost<
                            LabRow & { draft: LabDefinition }
                          >(`/guidance-labs/studio/labs/${row.id}/unpublish`, {
                            revision: row.revision,
                          });
                          setRow(next);
                          draft.session.open(
                            next.id,
                            next.revision,
                            next.draft,
                          );
                          await reload();
                          setNotice("أُلغي النشر للمحاولات الجديدة فقط.");
                        })
                      }
                    >
                      إلغاء النشر
                    </button>
                  )}
                  <button
                    disabled={busy || draft.saving}
                    onClick={async () => {
                      if (
                        (dirty || draft.recovery) &&
                        !(await confirmAction(
                          "استبدال تعديلات المسودة بنسخة الخادم؟ نزّل نسخة احتياطية قبل المتابعة إن كنت تحتاجها.",
                        ))
                      )
                        return;
                      void run(async () => {
                        draft.session.forgetRecovery();
                        await open(row.id);
                      });
                    }}
                  >
                    إعادة فتح المحفوظ
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        const next = await backendPost<LabRow>(
                          `/guidance-labs/studio/tracks/${trackId}/labs`,
                          { ...d, title: ("نسخة من " + d.title).slice(0, 100) },
                        );
                        await reload();
                        await open(next.id);
                      })
                    }
                  >
                    نسخ اللاب
                  </button>
                </div>
                <DefinitionEditor
                  key={row.id}
                  definition={d}
                  busy={busy || !!draft.recovery}
                  onChange={(next) => {
                    draft.session.update(next);
                  }}
                />
                <p className="gl-note">
                  المعاينة لا تشغّل الحل المرجعي تلقائيًا ولا تمنح درجات.
                  التقييم مراجعة فعلية بمعايير محفوظة؛ تشغيل Python/Backend على
                  خادم إترا غير مفعّل.
                </p>
              </>
            ) : (
              <div className="gl-empty">
                <h2>ابدأ بقالب ثم اجعله تجربتك</h2>
                <p>
                  اختر لابًا أو أنشئ واحدًا. الملفات والمهام والمعايير والحل
                  الخاص كلها قابلة للتعديل.
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
export const MentorGuidanceLabs = () => <GuidanceLabStudio />;
export const AdminGuidanceLabs = () => <GuidanceLabStudio admin />;
