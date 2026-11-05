import { useState } from "react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField, TextAreaField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from "../lib/backendClient";
import { formatArNumber } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog';

/** تصنيف كما يعيده `GET /categories` مع عدد الدورات الحيّة المرتبطة. */
export type CourseCategory = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  order: number;
  _count?: { courses: number };
};

const NO_CATEGORIES: CourseCategory[] = [];

type CategoryForm = {
  name: string;
  slug: string;
  description: string;
  order: string;
};

const EMPTY_FORM: CategoryForm = {
  name: "",
  slug: "",
  description: "",
  order: "0",
};

/** يشتقّ slug لاتينياً من الاسم — العربي لا يمرّ من `^[a-z0-9-]+$`. */
function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function validateCategoryForm(form: CategoryForm): string | null {
  if (form.name.trim().length < 2)
    return "اسم التصنيف مطلوب (حرفان على الأقل).";
  if (!/^[a-z0-9-]{2,80}$/.test(form.slug.trim())) {
    return "الـ slug يجب أن يكون أحرفاً إنجليزية صغيرة وأرقاماً وشرطات.";
  }
  if (form.order.trim() && Number.isNaN(Number(form.order))) {
    return "الترتيب يجب أن يكون رقماً.";
  }
  return null;
}

export function categoryPayload(form: CategoryForm) {
  return {
    name: form.name.trim(),
    slug: form.slug.trim(),
    // النصّ الفارغ يُرسَل `null` ليمسح وصفاً قائماً، لا يُحذف فيُقرأ «لا تغيّره».
    description: form.description.trim() || null,
    order: Number(form.order) || 0,
  };
}

export function AdminCategories() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CategoryForm>(EMPTY_FORM);

  const categoriesResource = useBackendResource<CourseCategory[]>({
    path: "/categories",
    initial: NO_CATEGORIES,
    auth: false,
    isEmpty: (items) => items.length === 0,
    errorMessage: "تعذّر تحميل التصنيفات.",
  });
  const categories = categoriesResource.data;
  const reload = categoriesResource.retry;

  function set(patch: Partial<CategoryForm>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError(null);
  }

  function openEdit(row: CourseCategory) {
    setEditingId(row.id);
    setForm({
      name: row.name,
      slug: row.slug,
      description: row.description ?? "",
      order: String(row.order ?? 0),
    });
    setShowForm(true);
    setError(null);
  }

  async function save() {
    const problem = validateCategoryForm(form);
    if (problem) {
      setError(problem);
      return;
    }
    setBusyId(editingId ?? "new");
    setError(null);
    try {
      const body = categoryPayload(form);
      if (editingId) {
        await backendPatch(`/categories/admin/${editingId}`, body);
      } else {
        await backendPost("/categories/admin", body);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      reload();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ التصنيف."));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(row: CourseCategory) {
    if (!(await confirmDialog(`حذف التصنيف «${row.name}»؟`))) return;
    setBusyId(row.id);
    setError(null);
    try {
      await backendDelete(`/categories/admin/${row.id}`);
      reload();
    } catch (err) {
      // الخادم يرفض حذف تصنيف قيد الاستعمال ويسمّي عدد الدورات — نعرض نصّه.
      setError(backendErrorMessage(err, "تعذّر حذف التصنيف."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Container>
      <PageHeader
        title="التصنيفات"
        subtitle="المجال الذي يظهر على بطاقة كل معسكر وفي فلترة المتجر."
        actions={
          <Button
            variant="primary"
            onClick={showForm ? () => setShowForm(false) : openCreate}
          >
            {showForm ? "إلغاء" : "إضافة تصنيف +"}
          </Button>
        }
      />

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {error}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
          >
            <InputField
              id="cat-name"
              label="اسم التصنيف"
              value={form.name}
              placeholder="برمجة"
              onChange={(e) => {
                const name = e.target.value;
                // الـslug يتبع الاسم أثناء الإنشاء فقط: تغييره لتصنيف قائم
                // يكسر روابط الفلترة المحفوظة.
                set(editingId ? { name } : { name, slug: slugify(name) });
              }}
            />
            <InputField
              id="cat-slug"
              label="slug (إنجليزي)"
              value={form.slug}
              placeholder="programming"
              onChange={(e) => set({ slug: e.target.value })}
            />
            <InputField
              id="cat-order"
              label="الترتيب"
              type="number"
              value={form.order}
              onChange={(e) => set({ order: e.target.value })}
            />
          </div>
          <TextAreaField
            id="cat-desc"
            label="وصف مختصر (اختياري)"
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />
          <div>
            <Button variant="primary" onClick={save} disabled={busyId !== null}>
              {busyId !== null
                ? "جارٍ الحفظ..."
                : editingId
                  ? "حفظ التعديل"
                  : "إنشاء التصنيف"}
            </Button>
          </div>
        </Card>
      ) : null}

      <DashboardResourceState
        state={categoriesResource}
        emptyTitle="لا توجد تصنيفات بعد"
        emptyDescription="أنشئ أول تصنيف لتنظيم المعسكرات في المتجر."
        emptyAction={<Button onClick={openCreate}>إضافة تصنيف</Button>}
        onRetry={categoriesResource.retry}
      >
        {() => (
          <Table
            rowKey={(r) => r.id}
            rows={categories}
            columns={[
              { key: "name", header: "التصنيف", render: (r) => r.name },
              { key: "slug", header: "slug", render: (r) => r.slug },
              {
                key: "order",
                header: "الترتيب",
                render: (r) => formatArNumber(r.order ?? 0),
              },
              {
                key: "usage",
                header: "المعسكرات",
                render: (r) => (
                  <Badge tone={r._count?.courses ? "success" : "gray"}>
                    {formatArNumber(r._count?.courses ?? 0)}
                  </Badge>
                ),
              },
              {
                key: "actions",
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
                      variant="danger"
                      disabled={busyId === r.id}
                      onClick={() => remove(r)}
                    >
                      حذف
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </DashboardResourceState>
    </Container>
  );
}
