import { useState } from "react";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { InputField, TextAreaField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { ImageUploader } from "../../components/ImageUploader/ImageUploader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { Table } from "../../components/Table/Table";
import { backendDelete, backendPatch, backendPost } from "../../lib/backendClient";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty, statusLabel } from "./shared";

type AdminBlogPost = {
  id: string;
  title: string;
  slug: string;
  status: string;
  excerpt?: string | null;
  // المتن والغلاف مطلوبان للتحرير: `listAllForAdmin` يعيد الصفّ كاملاً.
  content?: string | null;
  coverImageUrl?: string | null;
  author?: { fullName?: string | null } | null;
  category?: { name?: string | null } | null;
};

const EMPTY_BLOG_POSTS: AdminBlogPost[] = [];

const EMPTY_POST_FORM = {
  title: "",
  slug: "",
  excerpt: "",
  content: "",
  /*
   * غلاف المقال.
   *
   * العمود `coverImageUrl` موجود في القاعدة، و`blog.dto.ts` يقبله، و`seo`
   * يضعه في `og:image`، و`postCover` يفضّله على الصورة الاحتياطية — والحقل
   * الوحيد الناقص كان هذا: نموذج الأدمن لم يرسله قطّ. فكل مقال في المدوّنة
   * يظهر بإحدى أربع صور منسَّقة، ويُشارَك في واتساب بلا صورته.
   */
  coverImageUrl: "",
  status: "DRAFT" as string,
};

export function AdminBlog() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_POST_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  // غلافٌ لم يُعتمد بعد يقفل «نشر المقال» — وإلا نُشر المقال بلا صورته.
  const [coverBusy, setCoverBusy] = useState(false);
  const postsResource = useBackendResource({
    path: "/blog/admin/posts",
    initial: EMPTY_BLOG_POSTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مقالات المدونة",
  });
  const posts = postsResource.data;
  const reload = postsResource.retry;

  async function run(id: string, action: () => Promise<unknown>) {
    setBusyId(id);
    setError(null);
    try {
      await action();
      reload();
    } catch {
      setError("تعذّر تنفيذ العملية. تأكد من صلاحيات الإدارة.");
    } finally {
      setBusyId(null);
    }
  }

  function togglePublish(post: AdminBlogPost) {
    const status = post.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    void run(post.id, () => backendPatch(`/blog/posts/${post.id}`, { status }));
  }

  function removePost(post: AdminBlogPost) {
    if (!window.confirm(`حذف المقال «${post.title}»؟`)) return;
    void run(post.id, () => backendDelete(`/blog/posts/${post.id}`));
  }

  /*
   * تحرير مقال قائم.
   *
   * كانت الشاشة تُنشئ وتنشر وتحذف فقط — بلا تعديل. فمقالٌ فيه خطأ إملائي في
   * عنوانه لا يُصلَح إلا بحذفه وإعادة كتابته (وضياع تعليقاته ومشاهداته
   * ورابطه). وبعد إضافة الغلاف صار الأثر أوضح: كل مقال نُشر قبل اليوم لا
   * يمكن أن ينال غلافاً أبداً. و`PATCH /blog/posts/:id` يقبل الحقول كلّها
   * منذ البداية (`updatePostSchema = createPostSchema.partial()`).
   */
  function openEditPost(post: AdminBlogPost) {
    setEditingId(post.id);
    setForm({
      title: post.title,
      slug: post.slug,
      excerpt: post.excerpt ?? "",
      content: post.content ?? "",
      coverImageUrl: post.coverImageUrl ?? "",
      status: post.status,
    });
    setShowForm(true);
    setError(null);
  }

  function openCreatePost() {
    setEditingId(null);
    setForm(EMPTY_POST_FORM);
    setShowForm(true);
    setError(null);
  }

  async function savePost() {
    setError(null);
    if (
      form.title.trim().length < 3 ||
      !/^[a-z0-9-]+$/.test(form.slug.trim()) ||
      form.content.trim().length < 1
    ) {
      setError(
        "العنوان (٣ أحرف+)، الـ slug (أحرف صغيرة/أرقام/شرطات)، والمحتوى مطلوبة.",
      );
      return;
    }
    setBusyId(editingId ?? "new");
    try {
      const body = {
        title: form.title.trim(),
        slug: form.slug.trim(),
        excerpt: form.excerpt.trim() || undefined,
        content: form.content.trim(),
        coverImageUrl: form.coverImageUrl || undefined,
        status: form.status,
      };
      if (editingId) await backendPatch(`/blog/posts/${editingId}`, body);
      else await backendPost("/blog/posts", body);
      setForm(EMPTY_POST_FORM);
      setEditingId(null);
      setShowForm(false);
      reload();
    } catch {
      setError(
        editingId
          ? "تعذّر حفظ التعديلات. قد يكون الـ slug مستخدماً في مقال آخر."
          : "تعذّر إنشاء المقال. قد يكون الـ slug مستخدماً مسبقاً.",
      );
    } finally {
      setBusyId(null);
    }
  }

  if (postsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المدونة" />
        <DashboardResourceState
          state={postsResource}
          emptyTitle="لا توجد مقالات"
          onRetry={postsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المدونة"
        actions={
          <Button
            variant="primary"
            onClick={
              showForm ? () => setShowForm(false) : () => openCreatePost()
            }
          >
            {showForm ? "إلغاء" : "مقال جديد +"}
          </Button>
        }
      />
      {error ? <AdminEmpty text={error} /> : null}
      {showForm ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <div
            style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}
          >
            <InputField
              label="عنوان المقال"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <InputField
              label="slug (إنجليزي)"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value })}
              placeholder="my-post"
            />
          </div>
          <InputField
            label="مقتطف قصير (اختياري)"
            value={form.excerpt}
            onChange={(e) => setForm({ ...form, excerpt: e.target.value })}
          />
          <TextAreaField
            label="المحتوى"
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            rows={6}
          />
          <ImageUploader
            label="غلاف المقال (اختياري)"
            spec="blogCover"
            value={form.coverImageUrl || null}
            onChange={(url) => setForm({ ...form, coverImageUrl: url ?? "" })}
            onBusyChange={setCoverBusy}
          />
          <label style={{ display: "grid", gap: 4, maxWidth: 200 }}>
            <span className="etra-small" style={{ fontWeight: 700 }}>
              الحالة
            </span>
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="DRAFT">مسودة</option>
              <option value="PUBLISHED">منشور</option>
            </select>
          </label>
          <div>
            <Button
              variant="primary"
              onClick={savePost}
              disabled={busyId !== null || coverBusy}
            >
              {busyId !== null
                ? "جارٍ الحفظ..."
                : coverBusy
                  ? "اعتمد الغلاف أولاً"
                  : editingId
                    ? "حفظ التعديلات"
                    : "نشر المقال"}
            </Button>
          </div>
        </Card>
      ) : null}
      <Table
        rowKey={(r) => r.id}
        columns={[
          { key: "t", header: "العنوان", render: (r) => r.title },
          {
            key: "au",
            header: "الكاتب",
            render: (r) => r.author?.fullName ?? "—",
          },
          {
            key: "st",
            header: "الحالة",
            render: (r) => (
              <Badge tone={r.status === "PUBLISHED" ? "success" : "gray"}>
                {statusLabel(r.status)}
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
                  onClick={() => openEditPost(r)}
                >
                  تعديل
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === r.id}
                  onClick={() => togglePublish(r)}
                >
                  {r.status === "PUBLISHED" ? "إلغاء النشر" : "نشر"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === r.id}
                  onClick={() => removePost(r)}
                >
                  حذف
                </Button>
              </div>
            ),
          },
        ]}
        rows={posts}
      />
      {!posts.length ? <AdminEmpty text="لا توجد مقالات محفوظة بعد." /> : null}
    </Container>
  );
}
