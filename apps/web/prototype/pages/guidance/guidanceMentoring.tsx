import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  createGuidanceMentorSchema,
  updateGuidanceMentorSchema,
  GUIDANCE_MENTOR_STATUSES,
  GUIDANCE_MENTOR_STATUS_LABELS,
  GUIDANCE_TRACK_FAMILIES,
  GUIDANCE_TRACK_FAMILY_LABELS,
  GUIDANCE_ENROLLMENT_STATUS_LABELS,
  type GuidanceMentorStatus,
  type GuidanceTrackFamily,
} from "@etra/validators";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { backendErrorMessage } from "../../lib/backendClient";
import { useBackendResource } from "../../lib/useBackendResource";
import type { GuidanceTrackRow } from "../../lib/guidanceCatalogAdmin";
import {
  assignMentor,
  canAssign,
  createMentor,
  loadMatches,
  loadMentorCandidates,
  updateMentor,
  type GuidanceMentor,
  type MentorCandidate,
  type MentorStudent,
  type MatchingEnrollment,
  type MatchingDetail,
} from "../../lib/guidanceMentoring";
import { BriefSummary } from "./BriefSummary";
import "./admin-guidance.css";

const NO_MENTORS: GuidanceMentor[] = [];
const NO_TRACKS: GuidanceTrackRow[] = [];
const NO_QUEUE: MatchingEnrollment[] = [];
const NO_STUDENTS: MentorStudent[] = [];

export function AdminGuidanceMentorsPage() {
  const mentors = useBackendResource<GuidanceMentor[]>({
    path: "/guidance/admin/mentors",
    initial: NO_MENTORS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل المرشدين.",
  });
  const tracks = useBackendResource<GuidanceTrackRow[]>({
    path: "/guidance/admin/tracks",
    initial: NO_TRACKS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المسارات.",
  });
  const [editing, setEditing] = useState<GuidanceMentor | "new" | null>(null);
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="مرشدو الإرشاد"
          subtitle="ملفات الإرشاد مستقلة عن المعسكرات: المجالات والمسارات المؤهّل لها المرشد وسعة الطلاب الحالية."
          actions={
            <Button variant="primary" onClick={() => setEditing("new")}>
              ضمّ مرشد
            </Button>
          }
        />
        {editing ? (
          <DashboardResourceState
            state={tracks}
            emptyTitle="لا مسارات بعد"
            onRetry={tracks.retry}
          >
            {(rows) => (
              <MentorEditor
                key={editing === "new" ? "new" : editing.id}
                mentor={editing === "new" ? null : editing}
                tracks={rows}
                onClose={() => setEditing(null)}
                onSaved={() => {
                  setEditing(null);
                  mentors.retry();
                }}
              />
            )}
          </DashboardResourceState>
        ) : null}
        <DashboardResourceState
          state={mentors}
          emptyTitle="لا مرشدين في الإرشاد بعد"
          emptyDescription="ضمّ حساب مرشد وحدّد مجالاته وسعته."
          onRetry={mentors.retry}
        >
          {(rows) => (
            <div className="guidance-admin">
              {rows.map((m) => (
                <Card key={m.id} className="guidance-editor__section">
                  <div className="guidance-editor__section-head">
                    <h2>{m.fullName}</h2>
                    <Button variant="secondary" onClick={() => setEditing(m)}>
                      تعديل الملف
                    </Button>
                  </div>
                  <p>
                    {GUIDANCE_MENTOR_STATUS_LABELS[m.status]} ·{" "}
                    {m.active.toLocaleString("ar-SA")} من{" "}
                    {m.maxActive.toLocaleString("ar-SA")} طالب
                  </p>
                  <p>
                    {m.families
                      .map((f) => GUIDANCE_TRACK_FAMILY_LABELS[f])
                      .join("، ")}
                  </p>
                  <p>
                    المسارات المؤهّل لها:{" "}
                    {m.tracks.map((t) => t.title).join("، ") ||
                      "لم تُحدّد مسارات تخصصية"}
                  </p>
                  {m.bio ? <p>{m.bio}</p> : null}
                </Card>
              ))}
            </div>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  );
}

function MentorEditor({
  mentor,
  tracks,
  onClose,
  onSaved,
}: {
  mentor: GuidanceMentor | null;
  tracks: GuidanceTrackRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<MentorCandidate[]>([]);
  const [userId, setUserId] = useState("");
  const [families, setFamilies] = useState<GuidanceTrackFamily[]>(
    mentor?.families ?? [],
  );
  const [trackIds, setTrackIds] = useState<string[]>(
    mentor?.tracks.map((t) => t.id) ?? [],
  );
  const [capacity, setCapacity] = useState(String(mentor?.maxActive ?? 5));
  const [bio, setBio] = useState(mentor?.bio ?? "");
  const [status, setStatus] = useState<GuidanceMentorStatus>(
    mentor?.status ?? "ACTIVE",
  );
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function search() {
    setBusy(true);
    setError(null);
    try {
      setCandidates(await loadMentorCandidates(query));
      setSearched(true);
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر البحث."));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    const values = { families, trackIds, maxActive: Number(capacity), bio };
    const parsed = mentor
      ? updateGuidanceMentorSchema.safeParse({ ...values, status })
      : createGuidanceMentorSchema.safeParse({ ...values, userId });
    if (!parsed.success)
      return setError(parsed.error.issues.map((i) => i.message).join("، "));
    setBusy(true);
    setError(null);
    try {
      if (mentor) await updateMentor(mentor.id, { ...values, status });
      else await createMentor({ ...values, userId });
      onSaved();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ ملف المرشد."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="guidance-admin__form">
      <div className="guidance-editor__section-head">
        <h2>{mentor ? `تعديل ${mentor.fullName}` : "ضمّ مرشد للإرشاد"}</h2>
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          إغلاق
        </Button>
      </div>
      {!mentor ? (
        <>
          <InputField
            id="mentor-search"
            label="ابحث عن حساب مرشد"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div>
            <Button onClick={search} disabled={busy}>
              بحث
            </Button>
          </div>
          <SelectField
            id="mentor-user"
            label="الحساب"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
          >
            <option value="">اختر حساباً</option>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName} — {c.email}
              </option>
            ))}
          </SelectField>
          {searched && candidates.length === 0 ? (
            <p>لا حسابات مرشدين متاحة للضمّ بهذه الكلمات.</p>
          ) : null}
        </>
      ) : null}
      <fieldset>
        <legend>مجالات الإرشاد</legend>
        {GUIDANCE_TRACK_FAMILIES.map((f) => (
          <label key={f} style={{ display: "block" }}>
            <input
              type="checkbox"
              checked={families.includes(f)}
              onChange={(e) =>
                setFamilies(
                  e.target.checked
                    ? [...families, f]
                    : families.filter((v) => v !== f),
                )
              }
            />{" "}
            {GUIDANCE_TRACK_FAMILY_LABELS[f]}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>المسارات المؤهّل لها تحديداً (اختياري)</legend>
        {tracks.map((t) => (
          <label key={t.id} style={{ display: "block" }}>
            <input
              type="checkbox"
              checked={trackIds.includes(t.id)}
              onChange={(e) =>
                setTrackIds(
                  e.target.checked
                    ? [...trackIds, t.id]
                    : trackIds.filter((v) => v !== t.id),
                )
              }
            />{" "}
            {t.title}
          </label>
        ))}
      </fieldset>
      <InputField
        id="mentor-capacity"
        label="أقصى عدد طلاب قائمين (١–٦٠)"
        type="number"
        min={1}
        max={60}
        value={capacity}
        onChange={(e) => setCapacity(e.target.value)}
      />
      <TextAreaField
        id="mentor-bio"
        label="نبذة المرشد"
        maxLength={600}
        value={bio}
        onChange={(e) => setBio(e.target.value)}
      />
      {mentor ? (
        <SelectField
          id="mentor-status"
          label="حالة الاستقبال"
          value={status}
          onChange={(e) => setStatus(e.target.value as GuidanceMentorStatus)}
        >
          {GUIDANCE_MENTOR_STATUSES.map((s) => (
            <option key={s} value={s}>
              {GUIDANCE_MENTOR_STATUS_LABELS[s]}
            </option>
          ))}
        </SelectField>
      ) : null}
      {error ? (
        <p role="alert" className="guidance-admin__alert">
          {error}
        </p>
      ) : null}
      <div>
        <Button variant="primary" disabled={busy} onClick={save}>
          {busy ? "جارٍ الحفظ…" : "حفظ الملف"}
        </Button>
      </div>
    </Card>
  );
}

export function AdminGuidanceMatchingPage() {
  const queue = useBackendResource<MatchingEnrollment[]>({
    path: "/guidance/admin/matching",
    initial: NO_QUEUE,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل طابور المطابقة.",
  });
  const [detail, setDetail] = useState<MatchingDetail | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const request = useRef(0);
  const pendingAssignment = useRef<number | null>(null);
  const [searchParams] = useSearchParams();
  const enrollmentId = searchParams.get("enrollmentId");
  useEffect(() => {
    if (enrollmentId) {
      void open(enrollmentId);
    } else {
      // Removing the query returns to the queue. Cleanup invalidates any
      // previous request, so its completion cannot reset this new view.
      setDetail(null);
      setReason("");
      setError(null);
      setNotice(null);
      setBusy(false);
    }
    return () => {
      request.current++;
    };
  }, [enrollmentId]);
  async function open(id: string) {
    const current = ++request.current;
    setBusy(true);
    setError(null);
    setNotice(null);
    setDetail(null);
    setReason("");
    try {
      const next = await loadMatches(id);
      if (current === request.current) setDetail(next);
    } catch (err) {
      if (current === request.current)
        setError(backendErrorMessage(err, "تعذّر تحميل المرشحين."));
    } finally {
      if (current === request.current) setBusy(false);
    }
  }
  async function assign(id: string) {
    const current = request.current;
    if (!detail || busy || pendingAssignment.current === current) return;
    const submittedDetail = detail;
    const submittedReason = reason;
    pendingAssignment.current = current;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await assignMentor(submittedDetail, id, submittedReason);
      if (current === request.current) {
        setDetail(null);
        setReason("");
        setNotice("حُفظ التعيين وأُبلغ الطالب والمرشد.");
      }
      queue.retry();
    } catch (err) {
      if (current === request.current)
        setError(
          backendErrorMessage(
            err,
            "تعذّر التعيين. حدّث الترشيحات وراجع الحالة الحالية قبل المحاولة.",
          ),
        );
    } finally {
      if (pendingAssignment.current === current)
        pendingAssignment.current = null;
      if (current === request.current) setBusy(false);
    }
  }
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="مطابقة مرشدي الإرشاد"
          subtitle="راجع تقرير الطالب وأسباب الترشيح، ثم اعتمد التعيين بسبب مكتوب. الترتيب مساعد لقرارك."
        />
        {error ? (
          <p role="alert" className="guidance-admin__alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="guidance-admin__notice">
            {notice}
          </p>
        ) : null}
        {busy ? <p role="status">جارٍ تحميل أو حفظ المطابقة…</p> : null}
        {detail ? (
          <Card className="guidance-admin__form">
            <div className="guidance-editor__section-head">
              <h2>
                {detail.enrollment.student.fullName} —{" "}
                {detail.enrollment.track.title}
              </h2>
              <Button
                disabled={busy}
                variant="ghost"
                onClick={() => setDetail(null)}
              >
                إغلاق
              </Button>
            </div>
            <p>
              المرشد الحالي:{" "}
              {detail.enrollment.mentor?.fullName ?? "لم يُعيّن بعد"} ·{" "}
              {detail.enrollment.package.name}
            </p>
            <BriefSummary brief={detail.enrollment.brief?.brief} />
            <p>معايير غير مقاسة للمطابقة: {detail.unmeasured.join("، ")}.</p>
            <TextAreaField
              id="assignment-reason"
              label={
                detail.enrollment.mentor
                  ? "سبب تغيير المرشد"
                  : "سبب اعتماد التعيين"
              }
              hint="١٠ أحرف على الأقل، وحتى ٥٠٠ حرف. يُحفظ في سجل القرار."
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => open(detail.enrollment.enrollmentId)}
              >
                تحديث الترشيحات والحالة
              </Button>
            </div>
            {detail.candidates.length === 0 ? (
              <p>لا ملفات مرشدين للمطابقة بعد.</p>
            ) : (
              detail.candidates.map((c) => (
                <div className="guidance-editor__nested" key={c.mentorId}>
                  <strong>
                    {c.fullName} — {c.active.toLocaleString("ar-SA")} من{" "}
                    {c.maxActive.toLocaleString("ar-SA")} طالب
                  </strong>
                  {c.reasons.map((r) => (
                    <span key={r}>{r}</span>
                  ))}
                  {c.blockers.map((b) => (
                    <span className="guidance-admin__alert" key={b}>
                      مانع: {b}
                    </span>
                  ))}
                  <div>
                    <Button
                      variant="primary"
                      disabled={
                        busy || !canAssign(detail.enrollment, c, reason)
                      }
                      onClick={() => assign(c.mentorId)}
                    >
                      {c.mentorId === detail.enrollment.mentor?.id
                        ? "المرشد الحالي"
                        : detail.enrollment.mentor
                          ? "اعتماد تغيير المرشد"
                          : "اعتماد التعيين"}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </Card>
        ) : null}
        <DashboardResourceState
          state={queue}
          emptyTitle="لا اشتراكات للمطابقة"
          emptyDescription="تظهر الاشتراكات المدفوعة والقائمة هنا."
          onRetry={queue.retry}
        >
          {(rows) => (
            <div className="guidance-admin">
              {rows.map((e) => (
                <Card className="guidance-editor__section" key={e.enrollmentId}>
                  <h2>{e.student.fullName}</h2>
                  <p>
                    {e.track.title} · {e.package.name} ·{" "}
                    {GUIDANCE_ENROLLMENT_STATUS_LABELS[e.status]}
                  </p>
                  <p>المرشد: {e.mentor?.fullName ?? "بانتظار التعيين"}</p>
                  <div>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => open(e.enrollmentId)}
                    >
                      التقرير والترشيحات
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  );
}

export function MentorGuidanceStudentsPage() {
  const students = useBackendResource<MentorStudent[]>({
    path: "/guidance/mentor/students",
    initial: NO_STUDENTS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل طلاب الإرشاد.",
  });
  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="طلابي في الإرشاد"
          subtitle="طلاب الاشتراكات المعيّنة لك وتقاريرهم المجانية للتحضير للخطوة التالية."
        />
        <DashboardResourceState
          state={students}
          emptyTitle="لا طلاب معيّنين لك في الإرشاد"
          emptyDescription="يظهر الطالب هنا بعد اعتماد الأدمن تعيينك مرشداً له."
          onRetry={students.retry}
        >
          {(rows) => (
            <div className="guidance-admin">
              {rows.map((s) => (
                <Card className="guidance-editor__section" key={s.assignmentId}>
                  <h2>{s.student.fullName}</h2>
                  <p>{s.student.email}</p>
                  <p>
                    {s.track.title} · {s.package.name} ·{" "}
                    {GUIDANCE_ENROLLMENT_STATUS_LABELS[s.status]}
                  </p>
                  <BriefSummary brief={s.brief?.brief} />
                  <div>
                    <Button size="sm" variant="primary" to={`/mentor/guidance/students/${s.enrollmentId}`}>
                      التحدي الأساسي والخطة
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  );
}
