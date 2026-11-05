import { useMemo, useState } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { InputField, SelectField, TextAreaField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { ProductImageUploader } from "../../components/ProductImageUploader/ProductImageUploader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Table } from "../../components/Table/Table";
import { backendDelete, backendErrorMessage, backendPatch, backendPost } from "../../lib/backendClient";
import type { CourseCategory } from "../adminCategories";
import { EMPTY_COURSE_FORM, courseToForm, coursePayload, validateCourseForm, type AdminCourseRow, type CourseFormValues } from "../../lib/courseForm";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty } from "./shared";
import type { AdminPaginated } from "./shared";
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog';

type AdminCourse = AdminCourseRow;

const EMPTY_COURSES: AdminPaginated<AdminCourse> = { items: [], total: 0 };

const COURSE_LEVELS = ["BEGINNER", "INTERMEDIATE", "ADVANCED"] as const;

function levelLabelAr(level: string) {
  if (level === "INTERMEDIATE") return "متوسط";
  if (level === "ADVANCED") return "متقدم";
  return "مبتدئ";
}

const COURSE_STATUSES: Array<[string, string]> = [
  ["DRAFT", "مسودة"],
  ["PUBLISHED", "منشورة"],
  ["ARCHIVED", "مؤرشفة"],
];

function courseStatusLabel(status: string): string {
  return COURSE_STATUSES.find(([value]) => value === status)?.[1] ?? "مسودة";
}

function courseStatusTone(status: string): "success" | "warning" | "gray" {
  if (status === "PUBLISHED") return "success";
  if (status === "ARCHIVED") return "gray";
  return "warning";
}

const NO_CATEGORIES: CourseCategory[] = [];

/**
 * إدارة الدورات. كانت تُنشئ وتنشر وتحذف فقط بستة حقول من أصل خمسة عشر —
 * فلا غلاف ولا وصف ولا مدة ولا تصنيف، وهي بالضبط الحقول التي تجعل الدورة
 * تبدو حقيقية في الكتالوج. الآن محرّر كامل بزرّ تعديل لكل صف.
 *
 * المعسكرات لا تظهر هنا: لها `/admin/bootcamps` بحقولها الخاصة.
 */
export function AdminTracks() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [form, setForm] = useState<CourseFormValues>(EMPTY_COURSE_FORM);

  const coursesResource = useBackendResource({
    path: "/courses/admin?pageSize=100",
    initial: EMPTY_COURSES,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل المسارات",
  });
  const categoriesResource = useBackendResource<CourseCategory[]>({
    path: "/categories",
    initial: NO_CATEGORIES,
    auth: false,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل التصنيفات",
  });
  const courses = coursesResource.data;
  const categories = categoriesResource.data;
  const reload = () => {
    coursesResource.retry();
    categoriesResource.retry();
  };

  // المعسكر `Course` بـ`kind = BOOTCAMP`، ولوحته منفصلة بحقول المواعيد
  // والمقاعد. خلطهما هنا يعني تعديل معسكر بنموذج لا يعرض تواريخه.
  const rows = useMemo(
    () =>
      courses.items.filter((course) => (course.kind ?? "COURSE") === "COURSE"),
    [courses.items],
  );

  function set(patch: Partial<CourseFormValues>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_COURSE_FORM);
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  function openEdit(course: AdminCourse) {
    setEditingId(course.id);
    setForm(courseToForm(course));
    setShowForm(true);
    setError(null);
    setNotice(null);
  }

  async function run(
    id: string,
    action: () => Promise<unknown>,
    fallback: string,
  ) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      reload();
      return true;
    } catch (err) {
      setError(backendErrorMessage(err, fallback));
      return false;
    } finally {
      setBusyId(null);
    }
  }

  function togglePublish(course: AdminCourse) {
    const status = course.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    void run(
      course.id,
      () => backendPatch(`/courses/${course.id}`, { status }),
      "تعذّر تغيير حالة النشر.",
    );
  }

  async function removeCourse(course: AdminCourse) {
    if (!(await confirmDialog(`حذف المسار «${course.title}»؟`))) return;
    void run(
      course.id,
      () => backendDelete(`/courses/${course.id}`),
      "تعذّر حذف المسار.",
    );
  }

  async function save() {
    const problem = validateCourseForm(form);
    if (problem) {
      setError(problem);
      return;
    }
    const body = coursePayload(form);
    const ok = await run(
      editingId ?? "new",
      () =>
        editingId
          ? backendPatch(`/courses/${editingId}`, body)
          : backendPost("/courses", body),
      "تعذّر حفظ المسار. قد يكون الـ slug مستخدماً مسبقاً.",
    );
    if (ok) {
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_COURSE_FORM);
      setNotice(editingId ? "حُفظت التعديلات." : "أُنشئ المسار.");
    }
  }

  if (coursesResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المسارات" />
        <DashboardResourceState
          state={coursesResource}
          emptyTitle="لا توجد مسارات"
          onRetry={coursesResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }
  if (categoriesResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المسارات" />
        <DashboardResourceState
          state={categoriesResource}
          emptyTitle="لا توجد تصنيفات"
          onRetry={categoriesResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المسارات"
        subtitle="كل ما يُملأ هنا هو ما يراه الزائر في الكتالوج — والمسار لا يظهر للعامة حتى يُنشر."
        actions={
          <Button
            variant="primary"
            onClick={showForm ? () => setShowForm(false) : openCreate}
          >
            {showForm ? "إلغاء" : "إضافة مسار +"}
          </Button>
        }
      />

      {error ? <AdminEmpty text={error} /> : null}
      {notice ? (
        <p
          className="etra-small"
          role="status"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {notice}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
          >
            <InputField
              id="course-title"
              label="عنوان المسار"
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
            />
            <InputField
              id="course-slug"
              label="slug (إنجليزي)"
              value={form.slug}
              placeholder="intro-python"
              onChange={(e) => set({ slug: e.target.value })}
            />
          </div>

          <InputField
            id="course-short"
            label="الوصف المختصر (يظهر على البطاقة)"
            value={form.shortDescription}
            onChange={(e) => set({ shortDescription: e.target.value })}
          />
          <TextAreaField
            id="course-desc"
            label="الوصف الكامل"
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />

          <ProductImageUploader
            label="صورة غلاف المسار"
            value={form.thumbnailUrl || null}
            disabled={busyId !== null}
            onBusyChange={setImageBusy}
            onChange={(url) => set({ thumbnailUrl: url ?? "" })}
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 12,
            }}
          >
            <InputField
              id="course-price"
              label="السعر"
              type="number"
              min={0}
              step="0.01"
              value={form.price}
              onChange={(e) => set({ price: e.target.value })}
            />
            <InputField
              id="course-compare"
              label="سعر الشطب (اختياري)"
              type="number"
              min={0}
              step="0.01"
              value={form.compareAtPrice}
              onChange={(e) => set({ compareAtPrice: e.target.value })}
            />
            <InputField
              id="course-duration"
              label="المدة (ساعات)"
              type="number"
              value={form.durationHours}
              placeholder="غير محدّدة"
              onChange={(e) => set({ durationHours: e.target.value })}
            />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 12,
            }}
          >
            <SelectField
              id="course-category"
              label="التصنيف"
              value={form.categoryId}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              <option value="">بلا تصنيف</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="course-level"
              label="المستوى"
              value={form.level}
              onChange={(e) => set({ level: e.target.value })}
            >
              {COURSE_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {levelLabelAr(level)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="course-status"
              label="حالة النشر"
              value={form.status}
              onChange={(e) => set({ status: e.target.value })}
            >
              {COURSE_STATUSES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </div>

          {!categories.length ? (
            <p className="etra-small">
              لا توجد تصنيفات بعد — أنشئها من «التصنيفات» ليظهر مجال المسار على
              بطاقتها.
            </p>
          ) : null}

          <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={form.isFree}
              onChange={(e) => set({ isFree: e.target.checked })}
            />
            <span>مسار مجاني</span>
          </label>

          <div>
            <Button
              variant="primary"
              onClick={save}
              disabled={busyId !== null || imageBusy}
            >
              {busyId !== null
                ? "جارٍ الحفظ..."
                : editingId
                  ? "حفظ التعديل"
                  : "إنشاء المسار"}
            </Button>
            {/* زرّ معطَّل بلا سبب معروض يُقرأ عطلاً. */}
            {imageBusy ? (
              <p
                role="status"
                style={{ alignSelf: "center", margin: 0, fontSize: 13 }}
              >
                أنهِ اعتماد صورة الغلاف أولاً.
              </p>
            ) : null}
          </div>
        </Card>
      ) : null}

      <Table
        rowKey={(r) => r.id}
        columns={[
          {
            key: "n",
            header: "المسار",
            render: (r) => (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {r.thumbnailUrl ? (
                  <img
                    src={r.thumbnailUrl}
                    alt=""
                    style={{
                      width: 44,
                      height: 30,
                      borderRadius: 4,
                      objectFit: "cover",
                    }}
                  />
                ) : null}
                <span>{r.title}</span>
              </div>
            ),
          },
          {
            key: "cat",
            header: "التصنيف",
            render: (r) =>
              categories.find((c) => c.id === r.categoryId)?.name ?? "—",
          },
          {
            key: "d",
            header: "المدة",
            render: (r) =>
              r.durationMinutes && r.durationMinutes > 0
                ? `${formatArNumber(Math.round(r.durationMinutes / 60))} ساعة`
                : "—",
          },
          {
            key: "p",
            header: "السعر",
            render: (r) => (
              <SaudiRiyalAmount
                amount={r.isFree ? 0 : Number(r.price)}
                fractionDigits={0}
              />
            ),
          },
          {
            key: "st",
            header: "الحالة",
            render: (r) => (
              <Badge tone={courseStatusTone(r.status)}>
                {courseStatusLabel(r.status)}
              </Badge>
            ),
          },
          {
            key: "a",
            header: "",
            render: (r) => (
              <div style={{ display: "flex", gap: 6 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => openEdit(r)}
                >
                  تعديل
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => togglePublish(r)}
                >
                  {r.status === "PUBLISHED" ? "إخفاء" : "نشر"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === r.id}
                  onClick={() => removeCourse(r)}
                >
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={rows}
      />
      {!rows.length ? (
        <AdminEmpty text="لا توجد مسارات محفوظة حالياً." />
      ) : null}
    </Container>
  );
}
