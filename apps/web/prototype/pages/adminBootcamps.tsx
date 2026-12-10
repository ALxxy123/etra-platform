import { useEffect, useMemo, useRef, useState } from "react";
import { filterAdminBootcamps } from "../lib/adminBootcampFilters";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { Modal } from "../components/Modal/Modal";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { PartnerLockup } from "../components/PartnerLockup/PartnerLockup";
import { ProductImageUploader } from "../components/ProductImageUploader/ProductImageUploader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../components/Table/Table";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
} from "../lib/backendClient";
import {
  handoverLines,
  handoverPreviewPath,
  type MentorHandoverPreview,
} from "../lib/mentorHandover";
import {
  EMPTY_BOOTCAMP_FORM,
  bootcampPayload,
  bootcampToForm,
  parseFeatures,
  validateBootcampForm,
  type BootcampFormValues,
} from "../lib/bootcampForm";
import { enrollmentClosed } from "../lib/bootcampPerformance";
import {
  bootcampBadge,
  discountPercent,
  formatBootcampDateTime,
  type Bootcamp,
} from "../lib/bootcamps";
import { formatArNumber } from "../lib/formatAr";
import {
  bootcampFromForm,
  bootcampReadiness,
  scheduleSpanDays,
} from "../lib/bootcampPreview";
import { BootcampPreviewModal } from "../components/BootcampPreview/BootcampPreview";
import {
  Counter,
  EditorNav,
  EditorSection,
  PriceSummary,
} from "./adminBootcampEditorParts";
import { useBackendResource } from "../lib/useBackendResource";
import { BootcampFaqField } from "./adminBootcampFaqField";
import { BootcampPartnersField } from "./adminBootcampPartners";
import { BootcampDiscordSettings } from "./adminBootcampDiscord";
import { BootcampCatalogOrderModal } from "./adminBootcampCatalogOrder";
import { ListOrdered } from "lucide-react";
import "./adminBootcamps.css";

type MentorOption = {
  id: string;
  fullName: string;
  email: string;
  role: string;
};
type Paginated<T> = { items: T[]; total: number };

const NO_BOOTCAMPS: Bootcamp[] = [];
const NO_MENTORS: Paginated<MentorOption> = { items: [], total: 0 };

const LEVELS: Array<[string, string]> = [
  ["BEGINNER", "مبتدئ"],
  ["INTERMEDIATE", "متوسط"],
  ["ADVANCED", "متقدم"],
];

const STATUSES: Array<[string, string]> = [
  ["DRAFT", "مسودة"],
  ["PUBLISHED", "منشور"],
  ["ARCHIVED", "مؤرشف"],
];

const DELIVERY_MODES: Array<[string, string]> = [
  ["LIVE", "بث مباشر — جلسات بمواعيد"],
  ["RECORDED", "مسجّل — متاح فور الشراء"],
];

function statusTone(
  status: string | undefined,
): "success" | "warning" | "gray" {
  if (status === "PUBLISHED") return "success";
  if (status === "ARCHIVED") return "gray";
  return "warning";
}

function statusLabel(status: string | undefined): string {
  return STATUSES.find(([value]) => value === status)?.[1] ?? "مسودة";
}

export function AdminBootcamps() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [deliveryFilter, setDeliveryFilter] = useState("ALL");
  const editorRef = useRef<HTMLHeadingElement>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** `null` = النموذج مغلق · `'new'` = إنشاء · معرّف = تعديل */
  const [editing, setEditing] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [partnerLogoBusy, setPartnerLogoBusy] = useState(false);
  const [form, setForm] = useState<BootcampFormValues>(EMPTY_BOOTCAMP_FORM);
  /** مرشد المعسكر لحظة فتح التعديل — تغييره يستدعي معاينة أثره قبل الحفظ. */
  const [loadedMentorId, setLoadedMentorId] = useState("");
  const [handover, setHandover] = useState<MentorHandoverPreview | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);

  const bootcampsResource = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps/admin/list",
    initial: NO_BOOTCAMPS,
    isEmpty: (items) => items.length === 0,
    errorMessage: "تعذّر تحميل المعسكرات.",
  });
  const mentorsResource = useBackendResource<Paginated<MentorOption>>({
    path: "/users?role=MENTOR&pageSize=100",
    initial: NO_MENTORS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل قائمة المرشدين.",
  });
  const bootcamps = bootcampsResource.data;
  const visibleBootcamps = useMemo(() => filterAdminBootcamps(bootcamps, query, statusFilter, deliveryFilter), [bootcamps, query, statusFilter, deliveryFilter]);
  useEffect(() => {
    if (editing) editorRef.current?.focus();
  }, [editing]);
  const mentors = mentorsResource.data;
  const editedBootcamp = editing && editing !== "new" ? bootcamps.find((b) => b.course.id === editing) : undefined;
  const readiness = useMemo(() => bootcampReadiness(form), [form]);
  const span = scheduleSpanDays(form);
  const featureCount = parseFeatures(form.features).length;
  const previewBootcamp = useMemo(() => {
    const mentor = mentors.items.find((m) => m.id === form.mentorId);
    return bootcampFromForm(form, {
      mentor: mentor ? { id: mentor.id, fullName: mentor.fullName, avatarUrl: null } : null,
      curriculum: editedBootcamp?.curriculum,
      seatsTaken: editedBootcamp?.seatsTaken ?? 0,
    });
  }, [form, mentors.items, editedBootcamp]);

  const reload = bootcampsResource.retry;
  const set = (patch: Partial<BootcampFormValues>) =>
    setForm((f) => ({ ...f, ...patch }));

  const totals = useMemo(
    () => ({
      published: bootcamps.filter((b) => b.course.status === "PUBLISHED")
        .length,
      seatsTaken: bootcamps.reduce((sum, b) => sum + b.seatsTaken, 0),
    }),
    [bootcamps],
  );

  function openCreate() {
    setEditing("new");
    setForm(EMPTY_BOOTCAMP_FORM);
    setError(null);
    setNotice(null);
  }

  function openEdit(bootcamp: Bootcamp) {
    const values = bootcampToForm(bootcamp);
    setEditing(bootcamp.course.id);
    setForm(values);
    setLoadedMentorId(values.mentorId.trim());
    setError(null);
    setNotice(null);
  }

  function closeForm() {
    setEditing(null);
    setForm(EMPTY_BOOTCAMP_FORM);
    setLoadedMentorId("");
    setHandover(null);
  }

  async function run(
    id: string,
    action: () => Promise<unknown>,
    done?: string,
  ) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (done) setNotice(done);
      reload();
      return true;
    } catch (err) {
      setError(
        backendErrorMessage(
          err,
          "تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة.",
        ),
      );
      return false;
    } finally {
      setBusyId(null);
    }
  }

  /** النشر بلا وصف مختصر يعرض بطاقة فارغة في المتجر — يُمنع بسببٍ مسمّى. */
  function publishBlocker(): string | null {
    if (form.status !== "PUBLISHED") return null;
    const missing = readiness.filter((item) => item.level === "required" && !item.done);
    return missing.length
      ? `قبل النشر أكمل: ${missing.map((item) => item.label).join("، ")}.`
      : null;
  }

  async function save() {
    if (imageBusy || partnerLogoBusy || busyId !== null) return;
    const invalid = validateBootcampForm(form) ?? publishBlocker();
    if (invalid) {
      setError(invalid);
      setNotice(null);
      return;
    }
    /*
     * تغيير المرشد ينقل الطلاب والجلسات القادمة ويُغلق محادثات السابق للكتابة.
     * أثرٌ بهذا الحجم لا يُحفظ بضغطة واحدة: تُعرض المعاينة أولاً، والحفظ من
     * نافذتها وحدها.
     */
    const nextMentorId = form.mentorId.trim();
    if (editing && editing !== "new" && nextMentorId !== loadedMentorId) {
      setBusyId(editing);
      setError(null);
      setNotice(null);
      try {
        const preview = await backendGet<MentorHandoverPreview>(
          handoverPreviewPath(editing, nextMentorId || null),
        );
        if (preview.changes) {
          setHandover(preview);
          return;
        }
      } catch (err) {
        setError(backendErrorMessage(err, "تعذّر حساب أثر تغيير المرشد."));
        return;
      } finally {
        setBusyId(null);
      }
    }
    await persist();
  }

  async function persist() {
    const creating = editing === "new";
    const ok = await run(
      editing ?? "new",
      async () => {
        const links = [...form.partners];
        for (let i = 0; i < links.length; i++) {
          const link = links[i]!;
          if (link.name !== undefined && (!link.partnerId || link.name.trim() !== link.originalName || link.logoUrl !== link.originalLogoUrl)) {
            const partner = await backendPost<{ id: string }>("/partners", {
              name: link.name.trim(), logoUrl: link.logoUrl,
              slug: `bootcamp-${crypto.randomUUID()}`, published: false,
            });
            links[i] = { ...link, partnerId: partner.id, originalName: link.name.trim(), originalLogoUrl: link.logoUrl };
            // Retain successful creates on retry if saving the camp fails.
            set({ partners: [...links] });
          }
        }
        const payload = bootcampPayload({ ...form, partners: links });
        return creating ? backendPost("/courses", payload) : backendPatch(`/courses/${editing}`, payload);
      },
      creating ? "أُنشئ المعسكر." : "حُفظت التعديلات.",
    );
    if (ok) closeForm();
  }

  function togglePublish(bootcamp: Bootcamp) {
    const publishing = bootcamp.course.status !== "PUBLISHED";
    void run(
      bootcamp.course.id,
      () =>
        backendPatch(`/courses/${bootcamp.course.id}`, {
          status: publishing ? "PUBLISHED" : "DRAFT",
        }),
      publishing
        ? "نُشر المعسكر وصار ظاهراً في المتجر."
        : "أُخفي المعسكر عن المتجر.",
    );
  }

  function remove(bootcamp: Bootcamp) {
    // المقاعد المحجوزة مدفوعة: الحذف يخفي المعسكر عن مشترين دفعوا فعلاً.
    const paid = bootcamp.seatsTaken;
    const warning = paid
      ? `«${bootcamp.course.title}» فيه ${formatArNumber(paid)} مشترك دفعوا. حذفه يحجب المعسكر عنهم. متأكد؟`
      : `حذف المعسكر «${bootcamp.course.title}»؟`;
    if (!window.confirm(warning)) return;
    void run(
      bootcamp.course.id,
      () => backendDelete(`/courses/${bootcamp.course.id}`),
      "حُذف المعسكر.",
    );
  }

  if (
    mentorsResource.status !== "success" &&
    mentorsResource.status !== "empty"
  ) {
    return (
      <Container>
        <PageHeader title="إدارة المعسكرات" />
        <DashboardResourceState
          state={mentorsResource}
          emptyTitle="لا يوجد مرشدون"
          onRetry={mentorsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container className="admin-bootcamps-workspace">
      <PageHeader
        title="إدارة المعسكرات"
        subtitle={`${formatArNumber(bootcamps.length)} معسكراً · ${formatArNumber(totals.published)} منشور · ${formatArNumber(totals.seatsTaken)} مقعداً مباعاً`}
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => setOrderOpen(true)}
              disabled={totals.published < 2}
              title={
                totals.published < 2
                  ? "يلزم معسكران منشوران على الأقل لترتيبهما"
                  : undefined
              }
            >
              <ListOrdered aria-hidden size={16} style={{ marginInlineEnd: 6 }} />
              ترتيب العرض
            </Button>
            <Button variant="primary" onClick={editing ? closeForm : openCreate}>
              {editing ? "إغلاق النموذج" : "معسكر جديد +"}
            </Button>
          </>
        }
      />
      <BootcampCatalogOrderModal
        open={orderOpen}
        onClose={() => setOrderOpen(false)}
        onSaved={setNotice}
      />

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, color: "var(--etra-error, #b91c1c)" }}
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="etra-small" role="status" style={{ fontWeight: 700 }}>
          {notice}
        </p>
      ) : null}

      {editing ? (
        <Card className="admin-bootcamp-editor">
          <header className="bce-head">
            <div>
              <h3 ref={editorRef} tabIndex={-1} className="etra-h4" style={{ margin: 0 }}>
                {editing === "new" ? "معسكر جديد" : `تعديل: ${form.title || "بلا عنوان"}`}
              </h3>
              <p className="etra-small" style={{ margin: "4px 0 0" }}>
                أكمل الأقسام بالترتيب — الشريط الجانبي يوضّح ما ينقص، وزر المعاينة
                يريك المعسكر كما سيظهر للزائر قبل أن تحفظ.
              </p>
            </div>
            <div className="bce-head__actions">
              <Badge tone={statusTone(form.status)}>{statusLabel(form.status)}</Badge>
              <Button variant="secondary" onClick={() => setPreviewOpen(true)}>
                معاينة كمنتج
              </Button>
            </div>
          </header>

          <div className="bce-layout">
            <EditorNav readiness={readiness} onPreview={() => setPreviewOpen(true)} />

            <div className="bce-sections">
              <EditorSection id="basics">
                <div className="bce-grid bce-grid--2">
                  <InputField
                    id="bc-title"
                    label="عنوان المعسكر"
                    value={form.title}
                    onChange={(e) => set({ title: e.target.value })}
                    maxLength={120}
                    placeholder="مثال: معسكر بناء تطبيقات الذكاء الاصطناعي"
                  />
                  <InputField
                    id="bc-slug"
                    label="الرابط (slug) بالإنجليزية"
                    value={form.slug}
                    onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-") })}
                    placeholder="ai-bootcamp"
                    dir="ltr"
                    hint={
                      <>
                        سيكون الرابط:{" "}
                        <bdi dir="ltr" className="bce-url">
                          etra.sa/bootcamps/{form.slug.trim() || "…"}
                        </bdi>
                      </>
                    }
                  />
                </div>

                <InputField
                  id="bc-short"
                  label="وصف مختصر"
                  value={form.shortDescription}
                  onChange={(e) => set({ shortDescription: e.target.value })}
                  maxLength={300}
                  hint={
                    <>
                      يظهر على البطاقة وأعلى الصفحة وفي نتائج البحث — جملتان تكفيان.{" "}
                      <Counter value={form.shortDescription} max={300} />
                    </>
                  }
                />
                <TextAreaField
                  id="bc-desc"
                  label="الوصف الكامل"
                  rows={8}
                  value={form.description}
                  onChange={(e) => set({ description: e.target.value })}
                  hint="يظهر في «عن المعسكر». افصل الفقرات بسطر فارغ، واكتب العنوان الفرعي في سطر مستقل، وابدأ النقاط بـ «-»."
                />
                <ProductImageUploader
                  label="صورة غلاف المعسكر"
                  value={form.thumbnailUrl || null}
                  disabled={busyId !== null}
                  onBusyChange={setImageBusy}
                  onChange={(url) => set({ thumbnailUrl: url ?? "" })}
                />
              </EditorSection>

              <EditorSection id="pricing">
                <div className="bce-grid bce-grid--4">
                  <InputField
                    id="bc-price"
                    label="السعر (ريال)"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.price}
                    onChange={(e) => set({ price: e.target.value })}
                    hint="صفر = معسكر مجاني"
                  />
                  <InputField
                    id="bc-compare"
                    label="السعر قبل الخصم"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.compareAtPrice}
                    onChange={(e) => set({ compareAtPrice: e.target.value })}
                    hint="اختياري — يظهر مشطوباً"
                  />
                  <InputField
                    id="bc-seats"
                    label="عدد المقاعد"
                    type="number"
                    min={1}
                    value={form.seats}
                    onChange={(e) => set({ seats: e.target.value })}
                    hint="فارغ = بلا حدّ"
                  />
                  <InputField
                    id="bc-duration-hours"
                    label="ساعات المعسكر"
                    type="number"
                    min={0.25}
                    step={0.25}
                    value={form.durationHours}
                    onChange={(e) => set({ durationHours: e.target.value })}
                    hint="تظهر للزائر وتُطبع في الشهادة"
                  />
                </div>
                <PriceSummary price={form.price} compareAt={form.compareAtPrice} />
              </EditorSection>

              <EditorSection id="schedule">
                <SelectField
                  id="bc-delivery"
                  label="نوع المعسكر"
                  value={form.deliveryMode}
                  onChange={(e) =>
                    set({ deliveryMode: e.target.value === "RECORDED" ? "RECORDED" : "LIVE" })
                  }
                >
                  {DELIVERY_MODES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </SelectField>

                {form.deliveryMode === "RECORDED" ? (
                  <p className="bce-note">
                    المعسكر المسجّل متاح فور الشراء — لا مواعيد جلسات له، فيُخفى
                    تاريخا البداية والنهاية ويُصفَّران عند الحفظ.
                  </p>
                ) : (
                  <div className="bce-grid bce-grid--3">
                    <InputField
                      id="bc-starts"
                      label="بداية المعسكر"
                      type="datetime-local"
                      value={form.startsAt}
                      onChange={(e) => set({ startsAt: e.target.value })}
                      hint="بتوقيت الرياض"
                    />
                    <InputField
                      id="bc-ends"
                      label="نهاية المعسكر"
                      type="datetime-local"
                      value={form.endsAt}
                      onChange={(e) => set({ endsAt: e.target.value })}
                      hint="بتوقيت الرياض"
                    />
                    <InputField
                      id="bc-close"
                      label="إقفال التسجيل"
                      type="datetime-local"
                      value={form.enrollmentClosesAt}
                      onChange={(e) => set({ enrollmentClosesAt: e.target.value })}
                      hint="فارغ = مفتوح حتى نفاد المقاعد"
                    />
                  </div>
                )}
                {form.deliveryMode === "RECORDED" ? (
                  <InputField
                    id="bc-close-recorded"
                    label="إقفال التسجيل"
                    type="datetime-local"
                    value={form.enrollmentClosesAt}
                    onChange={(e) => set({ enrollmentClosesAt: e.target.value })}
                    hint="اختياري — بيع محدود المدّة يصحّ للمسجّل أيضاً"
                  />
                ) : span !== null ? (
                  <p className="bce-note bce-note--ok">
                    مدة المعسكر {formatArNumber(span)} {span === 1 ? "يوم" : "أيام"} من البداية إلى النهاية.
                  </p>
                ) : null}
              </EditorSection>

              <EditorSection id="content">
                <TextAreaField
                  id="bc-features"
                  label="مميزات المعسكر — سطر لكل ميزة"
                  rows={6}
                  value={form.features}
                  onChange={(e) => set({ features: e.target.value })}
                  placeholder={"محتوى مسجّل متاح لك في أي وقت — إن فاتك البث المباشر تتابعه مسجّلاً\nمرشد يرافقك على مدار المعسكر ويجيب أسئلتك\nمشروع تطبيقي تخرج بمراجعة فردية من المرشد"}
                  hint={
                    <>
                      تظهر قائمةً مُعلَّمة في صفحة المعسكر. حتى ١٢ ميزة، وكل ميزة ١٢٠ حرفاً كحدّ أقصى.{" "}
                      <span className={`bce-counter${featureCount > 12 ? " is-near" : ""}`}>
                        {formatArNumber(featureCount)} / {formatArNumber(12)}
                      </span>
                    </>
                  }
                />
                <BootcampFaqField faqs={form.faqs} onChange={(faqs) => set({ faqs })} />
              </EditorSection>

              <EditorSection id="team">
                <div className="bce-grid bce-grid--2">
                  <SelectField
                    id="bc-mentor"
                    label="المرشد المسؤول"
                    value={form.mentorId}
                    onChange={(e) => set({ mentorId: e.target.value })}
                    hint={
                      editing !== "new" && form.mentorId.trim() !== loadedMentorId
                        ? "تغيير المرشد ينقل طلابه وجلساته القادمة — تُعرض عليك المعاينة قبل الحفظ."
                        : "يدير الجلسات والتسجيلات — لا السعر ولا النشر"
                    }
                  >
                    <option value="">بلا مرشد مسنَد</option>
                    {mentors.items.map((mentor) => (
                      <option key={mentor.id} value={mentor.id}>
                        {mentor.fullName} — {mentor.email}
                      </option>
                    ))}
                  </SelectField>
                  <InputField
                    id="bc-discord"
                    label="رابط ديسكورد"
                    value={form.discordUrl}
                    onChange={(e) => set({ discordUrl: e.target.value })}
                    placeholder="https://discord.gg/…"
                    dir="ltr"
                    hint="لا يُكشف إلا لمن اشترى"
                  />
                </div>

                <BootcampPartnersField
                  key={editing}
                  links={form.partners}
                  onBusyChange={setPartnerLogoBusy}
                  accreditationConfirmed={form.accreditationConfirmed}
                  disabled={busyId !== null}
                  onChange={set}
                />
              </EditorSection>

              <EditorSection id="settings">
                <div className="bce-grid bce-grid--2">
                  <SelectField
                    id="bc-level"
                    label="المستوى"
                    value={form.level}
                    onChange={(e) => set({ level: e.target.value })}
                  >
                    {LEVELS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    id="bc-status"
                    label="حالة النشر"
                    value={form.status}
                    onChange={(e) => set({ status: e.target.value })}
                    hint={
                      form.status === "PUBLISHED"
                        ? "ظاهر للزائر في المتجر."
                        : form.status === "ARCHIVED"
                          ? "مخفيّ عن المتجر ومحفوظ للأرشيف."
                          : "مسودة — لا يراه إلا الأدمن."
                    }
                  >
                    {STATUSES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </SelectField>
                </div>

                <div className="bce-toggles">
                  <label className="bce-toggle">
                    <input
                      type="checkbox"
                      checked={form.comingSoon}
                      onChange={(e) => set({ comingSoon: e.target.checked })}
                    />
                    <span>
                      <strong>قريباً — إعلان مع تسجيل مبكر</strong>
                      <small>
                        يظهر بشارة «قريباً» ويبقى التسجيل مفتوحاً. لإيقاف البيع
                        استعمل «إقفال التسجيل» أو المقاعد.
                      </small>
                    </span>
                  </label>
                  <label className="bce-toggle">
                    <input
                      type="checkbox"
                      checked={form.hasCertificate}
                      onChange={(e) => set({ hasCertificate: e.target.checked })}
                    />
                    <span>
                      <strong>يوجد شهادة إتمام معسكر</strong>
                      <small>
                        {form.hasCertificate
                          ? "تظهر للزائر في تفاصيل المعسكر، وتُصدر للمشترك عند الإتمام."
                          : "لا تُعرض في صفحة المعسكر، ولا تُصدر شهادة لأي مشترك فيه."}
                      </small>
                    </span>
                  </label>
                  <label className="bce-toggle">
                    <input
                      type="checkbox"
                      checked={form.ambassadorEligible}
                      onChange={(e) => set({ ambassadorEligible: e.target.checked })}
                    />
                    <span>
                      <strong>مؤهَّل لبرنامج السفراء</strong>
                      <small>
                        {form.ambassadorEligible
                          ? "الشراء عبر رابط سفير يُحتسب في شرائح عمولته الشهرية."
                          : "الشراء عبر روابط السفراء لا يُحتسب في عمولاتهم."}
                      </small>
                    </span>
                  </label>
                </div>
              </EditorSection>
            </div>
          </div>

          <div className="admin-bootcamp-editor__save">
            <Button
              variant="primary"
              onClick={() => void save()}
              disabled={busyId !== null || imageBusy || partnerLogoBusy}
            >
              {busyId !== null
                ? "جارٍ الحفظ…"
                : editing === "new"
                  ? "إنشاء المعسكر"
                  : "حفظ التعديلات"}
            </Button>
            <Button variant="secondary" onClick={() => setPreviewOpen(true)}>
              معاينة كمنتج
            </Button>
            <Button variant="ghost" onClick={closeForm} disabled={busyId !== null}>
              إلغاء
            </Button>
            {/* زرّ معطَّل بلا سبب معروض يُقرأ عطلاً. */}
            {imageBusy ? (
              <p role="status" style={{ alignSelf: "center", margin: 0, fontSize: 13 }}>
                أنهِ اعتماد صورة الغلاف أولاً.
              </p>
            ) : null}
          </div>
        </Card>
      ) : null}

      {editing ? (
        <BootcampPreviewModal
          open={previewOpen}
          bootcamp={previewBootcamp}
          onClose={() => setPreviewOpen(false)}
        />
      ) : null}

      {/* تكامل Discord لمعسكر محفوظ — يُحفظ مستقلاً عن النموذج أعلاه. */}
      {editing && editing !== "new" ? <BootcampDiscordSettings key={editing} courseId={editing} /> : null}

      <div className="admin-bootcamp-toolbar">
        <InputField id="bootcamp-search" label="البحث في المعسكرات" type="search" placeholder="اسم المعسكر، الرابط أو المرشد…" value={query} onChange={event => setQuery(event.target.value)} />
        <SelectField id="bootcamp-status-filter" label="حالة النشر" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
          <option value="ALL">كل الحالات</option>
          {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectField>
        <SelectField id="bootcamp-delivery-filter" label="نوع المعسكر" value={deliveryFilter} onChange={event => setDeliveryFilter(event.target.value)}>
          <option value="ALL">كل الأنواع</option><option value="LIVE">بث مباشر</option><option value="RECORDED">مسجّل</option>
        </SelectField>
        {(query || statusFilter !== "ALL" || deliveryFilter !== "ALL") && <Button variant="ghost" onClick={() => { setQuery(""); setStatusFilter("ALL"); setDeliveryFilter("ALL"); }}>مسح الفلاتر</Button>}
      </div>
      {bootcampsResource.status === "success" && <p className="admin-results-count" role="status">عرض {formatArNumber(visibleBootcamps.length)} من {formatArNumber(bootcamps.length)} معسكر</p>}

      <DashboardResourceState
        state={bootcampsResource}
        emptyTitle="لا توجد معسكرات بعد"
        emptyDescription="أنشئ أول معسكر ليظهر هنا، ولن يظهر في المتجر حتى تنشره."
        emptyAction={<Button onClick={openCreate}>إنشاء معسكر</Button>}
        onRetry={bootcampsResource.retry}
      >
        {() => (
          <Table
            rowKey={(row) => row.course.id}
            rows={visibleBootcamps}
            columns={[
              {
                key: "title",
                header: "المعسكر",
                render: (row) => (
                  <div style={{ display: "grid", gap: 4 }}>
                    <strong>{row.course.title}</strong>
                    <span className="etra-small">/{row.course.slug}</span>
                    <PartnerLockup partners={row.partners} variant="inline" />
                  </div>
                ),
              },
              {
                key: "delivery",
                header: "النوع",
                render: (row) =>
                  row.course.deliveryMode === "RECORDED" ? (
                    <Badge tone="success">مسجّل</Badge>
                  ) : (
                    <Badge tone="gray">بث مباشر</Badge>
                  ),
              },
              {
                key: "dates",
                header: "المواعيد (الرياض)",
                render: (row) =>
                  row.course.startsAt ? (
                    <span className="etra-small">
                      {formatBootcampDateTime(row.course.startsAt)}
                      {row.course.endsAt
                        ? ` ← ${formatBootcampDateTime(row.course.endsAt)}`
                        : ""}
                    </span>
                  ) : row.course.deliveryMode === "RECORDED" ? (
                    <span className="etra-small">متاح فور الشراء</span>
                  ) : (
                    <span className="etra-small">غير مجدول</span>
                  ),
              },
              {
                key: "price",
                header: "السعر",
                render: (row) => {
                  const off = discountPercent(row);
                  return (
                    <span>
                      <SaudiRiyalAmount
                        amount={
                          row.course.isFree ? 0 : Number(row.course.price)
                        }
                        fractionDigits={0}
                      />
                      {off ? (
                        <s
                          className="etra-small"
                          style={{ marginInlineStart: 6, opacity: 0.7 }}
                        >
                          <SaudiRiyalAmount
                            amount={Number(row.course.compareAtPrice)}
                            fractionDigits={0}
                          />
                        </s>
                      ) : null}
                    </span>
                  );
                },
              },
              {
                key: "seats",
                header: "المقاعد",
                render: (row) =>
                  row.course.seats === null || row.course.seats === undefined
                    ? `${formatArNumber(row.seatsTaken)} (بلا حدّ)`
                    : `${formatArNumber(row.seatsTaken)} / ${formatArNumber(row.course.seats)}`,
              },
              {
                key: "mentor",
                header: "المرشد",
                render: (row) => row.mentor?.fullName ?? "—",
              },
              {
                key: "state",
                header: "الحالة",
                render: (row) => {
                  const badge = bootcampBadge(row);
                  return (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <Badge tone={statusTone(row.course.status)}>
                        {statusLabel(row.course.status)}
                      </Badge>
                      {badge ? (
                        <Badge tone={badge.tone}>{badge.text}</Badge>
                      ) : null}
                      {/*
                        القفل اليدوي يظهر صراحةً: `bootcampBadge` تعرض «نفدت
                        المقاعد» و«قريباً» لكنها لا تميّز قفلاً قرّره الأدمن،
                        فيبدو المعسكر مفتوحاً في الجدول ومقفلاً في المتجر.
                      */}
                      {enrollmentClosed(row.course.enrollmentClosesAt) ? (
                        <Badge tone="gray">التسجيل مقفل</Badge>
                      ) : null}
                    </div>
                  );
                },
              },
              {
                key: "actions",
                header: "الإجراءات",
                render: (row) => (
                  <div className="admin-bootcamp-actions">
                    {/*
                      «المسجّلون» أولاً: بعد النشر يصير سؤال الأدمن اليومي
                      «مَن اشترى وكيف يؤدّون؟» لا «كيف أعدّل العنوان؟».
                    */}
                    <Button
                      size="sm"
                      variant="secondary"
                      to={`/admin/bootcamps/${row.course.id}`}
                    >
                      المسجّلون
                    </Button>
                    {/*
                      رفع مقاطع الدروس نيابةً عن المرشد — ظاهرٌ في الصف لا مخبّأ
                      خلف «المسجّلون»: الأدمن لم يجده هناك (1.90.1).
                    */}
                    <Button
                      size="sm"
                      variant="ghost"
                      to={`/admin/bootcamps/${row.course.id}/videos`}
                    >
                      مقاطع الدروس
                    </Button>
                    <details className="admin-row-options">
                    <summary>المزيد من الإجراءات</summary>
                    <div className="admin-row-options__content">
                    {/*
                      «معاينة» قبل «نشر» عمداً: الترتيب هو التسلسل المقصود —
                      يفحص المحتوى بعين الطالب ثم ينشر. وتعمل على المسودّة،
                      وهي الحالة التي يُفحص فيها المحتوى فعلاً.
                    */}
                    <Button
                      size="sm"
                      variant="ghost"
                      to={`/admin/preview/courses/${row.course.id}`}
                    >
                      معاينة
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      to={`/admin/bootcamps/${row.course.id}/certificate-template`}
                    >
                      قالب الشهادة
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId !== null}
                      onClick={() => openEdit(row)}
                    >
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId !== null}
                      onClick={() => togglePublish(row)}
                    >
                      {row.course.status === "PUBLISHED" ? "إخفاء" : "نشر"}
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId !== null}
                      onClick={() => remove(row)}
                    >
                      حذف
                    </Button>
                    </div>
                    </details>
                  </div>
                ),
              },
            ]}
          />
        )}
      </DashboardResourceState>

      {bootcampsResource.status === "success" && bootcamps.length > 0 && visibleBootcamps.length === 0 && <div className="admin-filter-empty"><h3>لا توجد معسكرات مطابقة</h3><p>جرّب اسمًا آخر أو امسح الفلاتر لعرض جميع المعسكرات.</p><Button variant="secondary" onClick={() => { setQuery(""); setStatusFilter("ALL"); setDeliveryFilter("ALL"); }}>عرض كل المعسكرات</Button></div>}

      {!bootcamps.length ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          لا معسكرات بعد — أنشئ أول معسكر من الزرّ أعلاه.
        </p>
      ) : null}

      <Modal
        open={handover !== null}
        title="تأكيد تغيير المرشد"
        onClose={() => setHandover(null)}
        footer={
          <>
            <Button
              variant="primary"
              disabled={busyId !== null}
              onClick={() => {
                setHandover(null);
                void persist();
              }}
            >
              احفظ وانقل
            </Button>
            <Button variant="secondary" onClick={() => setHandover(null)}>
              تراجع
            </Button>
          </>
        }
      >
        {handover ? (
          <div className="handover-preview">
            <p className="handover-preview__route">
              <span>{handover.from?.fullName ?? "بلا مرشد"}</span>
              <span aria-hidden="true">←</span>
              <strong>{handover.to?.fullName ?? "بلا مرشد"}</strong>
            </p>
            <ul>
              {handoverLines(handover).map((line) => (
                <li key={line.text} className={`is-${line.tone}`}>
                  {line.text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Modal>
    </Container>
  );
}
