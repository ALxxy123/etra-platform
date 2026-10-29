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
  GUIDANCE_LANGUAGES,
  GUIDANCE_LANGUAGE_LABELS,
  type GuidanceMatchingRequirements,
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
import type {
  GuidanceTrackRow,
  GuidanceVersionDetail,
} from "../../lib/guidanceCatalogAdmin";
import {
  assignMentor,
  canAssign,
  createMentor,
  loadMatches,
  updateMentor,
  type GuidanceMentor,
  type MentorCandidate,
  type MentorStudent,
  type MatchingEnrollment,
  type MatchingDetail,
} from "../../lib/guidanceMentoring";
import { AccountPicker } from "./AccountPicker";
import { BriefSummary } from "./BriefSummary";
import "./admin-guidance.css";
import "./guidance-mentoring.css";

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
                    {m.tracks.map((t) => `${t.title} (${t.active ?? 0} / ${t.maxActive ?? "السقف الإجمالي"})`).join("، ") ||
                      "لم تُحدّد مسارات تخصصية"}
                  </p>
                  {m.bio ? <p>{m.bio}</p> : null}
                  <p>
                    {m.eligibility
                      ? `أهلية موثقة حتى ${new Date(m.eligibility.availableUntil).toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh" })} · ${m.eligibility.languages.map((l) => GUIDANCE_LANGUAGE_LABELS[l]).join("، ")} · ${m.eligibility.weeklyMinutes.toLocaleString("ar-SA")} دقيقة أسبوعياً`
                      : "الأهلية والتوفر لم يُوثّقا بعد؛ التعيينات الجديدة تتطلب استكمال الملف."}
                  </p>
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
  const [userId, setUserId] = useState("");
  const [families, setFamilies] = useState<GuidanceTrackFamily[]>(
    mentor?.families ?? [],
  );
  const [trackIds, setTrackIds] = useState<string[]>(
    mentor?.tracks.map((t) => t.id) ?? [],
  );
  const [capacity, setCapacity] = useState(String(mentor?.maxActive ?? 5));
  const [trackCapacities, setTrackCapacities] = useState<Record<string, string>>(
    Object.fromEntries(mentor?.tracks.map((t) => [t.id, t.maxActive == null ? "" : String(t.maxActive)]) ?? []),
  );
  const [bio, setBio] = useState(mentor?.bio ?? "");
  const [verified, setVerified] = useState(!!mentor?.eligibility);
  const [languages, setLanguages] = useState<("ar" | "en")[]>(
    mentor?.eligibility?.languages ?? [],
  );
  const [levelKeys, setLevelKeys] = useState<Record<string, string[]>>(
    Object.fromEntries(
      mentor?.eligibility?.tracks.map((t) => [t.trackId, t.levelKeys]) ?? [],
    ),
  );
  const [weeklyMinutes, setWeeklyMinutes] = useState(
    String(mentor?.eligibility?.weeklyMinutes ?? ""),
  );
  const [availableUntil, setAvailableUntil] = useState(
    mentor?.eligibility
      ? new Date(mentor.eligibility.availableUntil).toLocaleDateString(
          "en-CA",
          { timeZone: "Asia/Riyadh" },
        )
      : "",
  );
  const [verificationNote, setVerificationNote] = useState(
    mentor?.eligibility?.verificationNote ?? "",
  );
  const [status, setStatus] = useState<GuidanceMentorStatus>(
    mentor?.status ?? "ACTIVE",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trackQuery, setTrackQuery] = useState("");
  const visibleTracks = tracks.filter((track) => track.title.toLocaleLowerCase().includes(trackQuery.trim().toLocaleLowerCase()));
  async function save() {
    const values = {
      families,
      trackIds,
      trackCapacities: trackIds.map((trackId) => ({ trackId, maxActive: trackCapacities[trackId]?.trim() ? Number(trackCapacities[trackId]) : null })),
      maxActive: Number(capacity),
      bio,
      eligibility: verified
        ? {
            languages,
            tracks: trackIds.map((trackId) => ({
              trackId,
              levelKeys: levelKeys[trackId] ?? [],
            })),
            weeklyMinutes: Number(weeklyMinutes),
            availableUntil: `${availableUntil}T23:59:59+03:00`,
            verificationNote,
          }
        : null,
    };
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
    <Card className="guidance-admin__form guidance-mentor-form" aria-label="إعداد ملف المرشد">
      <div className="guidance-editor__section-head">
        <h2>{mentor ? `تعديل ${mentor.fullName}` : "ضمّ مرشد للإرشاد"}</h2>
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          إغلاق
        </Button>
      </div>
      {!mentor ? (
        <AccountPicker<MentorCandidate>
          label="حسابات المرشدين غير المضافين بعد"
          hint="تظهر حسابات دور «مرشد» النشطة مباشرة؛ اختر واحداً ثم حدّد مساراته وسعته أدناه."
          path="/guidance/admin/mentor-candidates"
          value={userId}
          onChange={(account) => setUserId(account?.id ?? "")}
          emptyTitle="كل حسابات المرشدين النشطة مضافة للإرشاد"
          disabled={busy}
        />
      ) : null}
      <details className="guidance-mentor-form__optional">
        <summary>تصنيفات الخبرة الإضافية (اختياري)</summary>
        <p className="guidance-admin__muted">للتعريف بخبرة المرشد فقط؛ اختر مساراته الفعلية في الخطوة التالية.</p>
      <fieldset>
        <legend>مجالات الخبرة</legend>
        {GUIDANCE_TRACK_FAMILIES.map((f) => (
          <label key={f} className="guidance-mentor-form__check">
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
      </details>
      <fieldset>
        <legend>المسارات التي يشرف عليها المرشد</legend>
        <p className="guidance-admin__muted">اختر مسارًا واحدًا على الأقل. سيجهّز المرشد محتواه ويتابع الطلاب المسندين إليه فقط.</p>
        {!tracks.length && <p role="status">لا توجد مسارات بعد. أضف مسارًا من «المسارات والمحتوى»، ثم عُد لربط المرشد.</p>}
        {tracks.length > 8 && <InputField id="mentor-track-search" label="تصفية المسارات" type="search" value={trackQuery} onChange={(event) => setTrackQuery(event.target.value)} />}
        <div className="guidance-mentor-form__tracks">
        {visibleTracks.map((t) => (
          <label key={t.id} className="guidance-mentor-form__check">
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
        </div>
        {!!tracks.length && !visibleTracks.length && <p role="status">لا يوجد مسار يطابق البحث.</p>}
        <p className="guidance-admin__muted">المسارات المختارة: {trackIds.length.toLocaleString("ar-SA")}</p>
      </fieldset>
      {tracks.filter((t) => trackIds.includes(t.id)).map((t) => (
        <InputField key={`capacity-${t.id}`} id={`mentor-track-capacity-${t.id}`} label={`سعة ${t.title}`} type="number" min={1} max={60}
          value={trackCapacities[t.id] ?? ""} onChange={(e) => setTrackCapacities((old) => ({ ...old, [t.id]: e.target.value }))}
          hint="اتركها فارغة لاستخدام السقف الإجمالي فقط. لا يمكن خفض السعة دون عدد الطلاب القائمين." />
      ))}
      <fieldset>
        <legend>التخصص واللغة والتوفر</legend>
        <p>
          راجع تخصص المرشد ومستواه ولغاته والوقت المتاح معه. الإقرار يُحفظ في
          سجل التدقيق ولا يغيّر تعييناته القائمة.
        </p>
        <label>
          <input
            type="checkbox"
            checked={verified}
            onChange={(e) => setVerified(e.target.checked)}
          />{" "}
          وثّقت أهلية المرشد وتوفره
        </label>
        {verified ? (
          <>
            <fieldset>
              <legend>لغات الإرشاد المؤكدة</legend>
              {GUIDANCE_LANGUAGES.map((language) => (
                <label key={language} className="guidance-mentor-form__check">
                  <input
                    type="checkbox"
                    checked={languages.includes(language)}
                    onChange={(e) =>
                      setLanguages(
                        e.target.checked
                          ? [...languages, language]
                          : languages.filter((l) => l !== language),
                      )
                    }
                  />{" "}
                  {GUIDANCE_LANGUAGE_LABELS[language]}
                </label>
              ))}
            </fieldset>
            {tracks
              .filter((t) => trackIds.includes(t.id))
              .map((track) => (
                <MentorTrackLevels
                  key={track.id}
                  track={track}
                  selected={levelKeys[track.id] ?? []}
                  onChange={(keys) =>
                    setLevelKeys((old) => ({ ...old, [track.id]: keys }))
                  }
                />
              ))}
            <InputField
              id="mentor-weekly-minutes"
              label="الدقائق المتاحة أسبوعياً للإرشاد"
              type="number"
              min={1}
              max={10080}
              value={weeklyMinutes}
              onChange={(e) => setWeeklyMinutes(e.target.value)}
              hint="وقت أكّده المرشد؛ لا يُستنتج من عدد طلابه."
            />
            <InputField
              id="mentor-available-until"
              label="التوفر مؤكد حتى (بتوقيت الرياض)"
              type="date"
              value={availableUntil}
              onChange={(e) => setAvailableUntil(e.target.value)}
              hint="بعد هذا التاريخ يلزم تحديث التوفر قبل أي تعيين جديد."
            />
            <TextAreaField
              id="mentor-verification-note"
              label="أساس التحقق من الأهلية والتوفر"
              minLength={10}
              maxLength={500}
              value={verificationNote}
              onChange={(e) => setVerificationNote(e.target.value)}
              hint="وثّق مراجعة التخصص والمستويات واللغة والتوفر وأي تعارض مصالح معروف."
            />
          </>
        ) : null}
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
      <div className="guidance-mentor-form__save">
        <p className="guidance-admin__muted">يمكن حفظ الملف الآن؛ يلزم توثيق الأهلية والتوفر قبل إسناد الطلاب.</p>
        <Button variant="primary" disabled={busy || (!mentor && !userId) || trackIds.length === 0} onClick={save}>
          {busy ? "جارٍ الحفظ…" : "حفظ الملف"}
        </Button>
      </div>
    </Card>
  );
}

function MentorTrackLevels({
  track,
  selected,
  onChange,
}: {
  track: GuidanceTrackRow;
  selected: string[];
  onChange: (keys: string[]) => void;
}) {
  const version =
    track.versions.find((v) => v.status === "PUBLISHED") ?? track.versions[0];
  const resource = useBackendResource<GuidanceVersionDetail | null>({
    path: version ? `/guidance/admin/versions/${version.id}` : null,
    initial: null,
    isEmpty: (value) => !value,
    errorMessage: "تعذّر تحميل مستويات المسار.",
  });
  return (
    <fieldset>
      <legend>مستويات {track.title} المؤهّل لها</legend>
      <DashboardResourceState
        state={resource}
        emptyTitle="أضف مستويات المسار أولاً"
        onRetry={resource.retry}
      >
        {(value) =>
          value ? (
            <>
              {value.content.levels.map((level) => (
                <label key={level.key} className="guidance-mentor-form__check">
                  <input
                    type="checkbox"
                    checked={selected.includes(level.key)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked
                          ? [...selected, level.key]
                          : selected.filter((key) => key !== level.key),
                      )
                    }
                  />{" "}
                  {level.title}
                </label>
              ))}
              {selected
                .filter(
                  (key) =>
                    !value.content.levels.some((level) => level.key === key),
                )
                .map((key) => (
                  <label key={key} className="guidance-mentor-form__check">
                    <input
                      type="checkbox"
                      checked
                      onChange={() =>
                        onChange(selected.filter((v) => v !== key))
                      }
                    />{" "}
                    مستوى من إصدار سابق: {key}
                  </label>
                ))}
            </>
          ) : null
        }
      </DashboardResourceState>
    </fieldset>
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
  const [language, setLanguage] = useState<"" | "ar" | "en">("");
  const [levelKey, setLevelKey] = useState("");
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
  async function open(id: string, requirements?: GuidanceMatchingRequirements) {
    const current = ++request.current;
    setBusy(true);
    setError(null);
    setNotice(null);
    setDetail(null);
    setReason("");
    try {
      const next = await loadMatches(id, requirements);
      if (current === request.current) {
        setDetail(next);
        setLanguage(requirements?.language ?? "");
        setLevelKey(requirements?.levelKey ?? "");
      }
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
            <p>
              أكّد لغة التواصل والمستوى مع الطالب. لا تُستنتج اللغة من اسم
              الطالب أو من لغة الصفحة.
            </p>
            <SelectField
              id="matching-language"
              label="لغة الإرشاد المتفق عليها"
              value={language}
              onChange={(e) => setLanguage(e.target.value as "" | "ar" | "en")}
            >
              <option value="">اختر بعد التأكيد مع الطالب</option>
              {GUIDANCE_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {GUIDANCE_LANGUAGE_LABELS[l]}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="matching-level"
              label="مستوى المسار المطلوب"
              value={levelKey}
              onChange={(e) => setLevelKey(e.target.value)}
            >
              <option value="">اختر المستوى بعد مراجعة التقرير</option>
              {detail.enrollment.levels.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.title}
                </option>
              ))}
            </SelectField>
            <Button
              variant="secondary"
              disabled={busy || !language || !levelKey}
              onClick={() => {
                if (language && levelKey)
                  void open(detail.enrollment.enrollmentId, {
                    language,
                    levelKey,
                  });
              }}
            >
              مراجعة الترشيحات بهذه المتطلبات
            </Button>
            {detail.requirements?.language !== language ||
            detail.requirements?.levelKey !== levelKey ? (
              <p role="status">
                راجع الترشيحات بمتطلبات الطالب الحالية قبل اعتماد التعيين.
              </p>
            ) : null}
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
                onClick={() =>
                  open(
                    detail.enrollment.enrollmentId,
                    detail.requirements ?? undefined,
                  )
                }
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
                        busy ||
                        detail.requirements?.language !== language ||
                        detail.requirements?.levelKey !== levelKey ||
                        !canAssign(
                          detail.enrollment,
                          c,
                          reason,
                          detail.requirements,
                        )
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
                    <Button
                      size="sm"
                      variant="primary"
                      to={`/mentor/guidance/students/${s.enrollmentId}`}
                    >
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
