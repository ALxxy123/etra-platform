import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  definitionSchema,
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
import { FileWorkspace, LabExperience } from "./LabWorkspace";
import {
  STATUS_LABELS,
  type Track,
  type LabRow,
  type Attempt,
} from "./labTypes";
type Template = { id: string; definition: LabDefinition };
type ReviewCard = {
  id: string;
  title: string;
  status: Attempt["status"];
  score: number | null;
  student: { id: string; name: string };
  labVersion: number;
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
      <h2>إسناد المرشد المسؤول عن اللابات</h2>
      <p className="gl-note">
        إسناد مستقل لكل مسار. سحب الإسناد يمنع التأليف والمراجعة في الطلب
        التالي. لا يعدّل إسناد الشبكات.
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
  busy,
}: {
  attempt: Attempt;
  onReviewed: (data: unknown) => void;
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
  const [labSearch, setLabSearch] = useState("");
  const [params] = useSearchParams();
  const [tracks, setTracks] = useState<Track[]>([]),
    [trackId, setTrackId] = useState(params.get("trackId") ?? ""),
    [templates, setTemplates] = useState<Template[]>([]),
    [templateId, setTemplateId] = useState(""),
    [rows, setRows] = useState<LabRow[]>([]),
    [row, setRow] = useState<LabRow>(),
    [d, setD] = useState<LabDefinition>(),
    [panel, setPanel] = useState("labs"),
    [reviews, setReviews] = useState<ReviewCard[]>([]),
    [review, setReview] = useState<Attempt>(),
    [audits, setAudits] = useState<
      { id: string; action: string; createdAt: string }[]
    >([]),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const access = async () => {
    const a = await backendGet<{ tracks: Track[] }>(
      "/guidance-labs/studio/access",
    );
    setTracks(a.tracks);
    setTrackId((current) =>
      a.tracks.some((t) => t.id === current)
        ? current
        : (a.tracks[0]?.id ?? ""),
    );
    if (a.tracks.length)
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
    if (!trackId) return;
    setRows(
      await backendGet<LabRow[]>(
        `/guidance-labs/studio/tracks/${trackId}/labs`,
      ),
    );
  };
  const track = tracks.find((t) => t.id === trackId),
    available = templates.filter((t) => t.definition.family === track?.family),
    selectedTemplate =
      available.find((t) => t.id === templateId) ?? available[0];
  useEffect(() => {
    setRow(undefined);
    setD(undefined);
    setDirty(false);
    setReview(undefined);
    setReviews([]);
    setPanel("labs");
    if (trackId)
      void reload().catch((e) =>
        setError(backendErrorMessage(e, "تعذر تحميل اللابات")),
      );
  }, [trackId]);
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
    setD(next.draft);
    setDirty(false);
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
    const next = await backendPut<LabRow & { draft: LabDefinition }>(
      `/guidance-labs/studio/labs/${row.id}`,
      { revision: row.revision, definition: parsed.data },
    );
    setRow(next);
    setD(next.draft);
    setDirty(false);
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
            disabled={busy}
            onClick={() => setPanel("labs")}
          >
            تأليف اللابات
          </button>
          <button
            disabled={!trackId || busy || dirty}
            aria-pressed={panel === "reviews"}
            onClick={() =>
              run(async () => {
                setReviews(
                  await backendGet(
                    `/guidance-labs/studio/tracks/${trackId}/reviews`,
                  ),
                );
                setPanel("reviews");
                setReview(undefined);
              })
            }
          >
            تسليمات الطلاب
          </button>
          <button
            disabled={!trackId || busy || dirty}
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
            بعد أن تسند الإدارة إليك مسارًا، تظهر مكتبة قوالبه وصلاحية التأليف
            والمراجعة. الشبكات لها مساحتها المستقلة.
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
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} · {FAMILY_LABELS[t.family]}
                  </option>
                ))}
              </select>
            </label>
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
                  setNotice("أُنشئ لاب من قالب قابل للتعديل؛ راجعه قبل النشر.");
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
              احفظ التعديلات أو أعد فتح المحفوظ قبل الانتقال. المحاولات السابقة
              تحتفظ بنسخها ومعاييرها.
            </p>
          </aside>
          <section className="gl-card gl-studio-main">
            {panel === "audit" ? (
              <>
                <h2>سجل الإسناد والنشر والمراجعة</h2>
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
                <div className="gl-reviewlist">
                  {reviews.map((r) => (
                    <button
                      className="gl-history"
                      key={r.id}
                      disabled={busy}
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
                    busy={busy}
                    onReviewed={(raw) =>
                      run(async () => {
                        setReview(
                          await backendPost<Attempt>(
                            `/guidance-labs/studio/reviews/${review.id}`,
                            raw,
                          ),
                        );
                        setReviews(
                          await backendGet(
                            `/guidance-labs/studio/tracks/${trackId}/reviews`,
                          ),
                        );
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
                <div className="gl-tools">
                  <button
                    className="gl-primary"
                    disabled={busy || !dirty}
                    onClick={() => run(save)}
                  >
                    حفظ المسودة
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        const check = await backendPost<{ notice: string }>(
                          `/guidance-labs/studio/labs/${row.id}/readiness`,
                          { revision: row.revision },
                        );
                        setNotice("جاهز بنيويًا للنشر. " + check.notice);
                      })
                    }
                  >
                    فحص الجاهزية
                  </button>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        const next = await backendPost<
                          LabRow & { draft: LabDefinition }
                        >(`/guidance-labs/studio/labs/${row.id}/publish`, {
                          revision: row.revision,
                        });
                        setRow(next);
                        setD(next.draft);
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
                      disabled={busy || dirty}
                      onClick={() =>
                        run(async () => {
                          setRow(
                            await backendPost(
                              `/guidance-labs/studio/labs/${row.id}/unpublish`,
                              { revision: row.revision },
                            ),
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
                    disabled={busy}
                    onClick={() => run(() => open(row.id))}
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
                  busy={busy}
                  onChange={(next) => {
                    setD(next);
                    setDirty(true);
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
