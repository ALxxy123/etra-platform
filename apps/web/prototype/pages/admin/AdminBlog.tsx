import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  CheckCircle2,
  Eye,
  FilePenLine,
  Inbox,
  MessageSquareWarning,
  Pencil,
  Plus,
  Search,
  Star,
  Tags,
  Trash2,
} from "lucide-react";
import { blogPublishIssues } from "@etra/validators";
import { Avatar } from "../../components/Avatar/Avatar";
import { Badge } from "../../components/Badge/Badge";
import { BlogBlocks } from "../../components/BlogBlocks/BlogBlocks";
import { BlogEditor, EMPTY_BLOG_DRAFT, type BlogDraft } from "../../components/BlogEditor/BlogEditor";
import { Button } from "../../components/Button/Button";
import { Container } from "../../components/Container/Container";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { PlainProse } from "../../components/PlainProse/PlainProse";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
} from "../../lib/backendClient";
import { BLOG_STATUS, authorTitle, formatPostDate, type BlogCategory, type BlogPostStatus } from "../../lib/blogData";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import {
  SaveIndicator,
  draftFromPost,
  useCategories,
  useUnsavedGuard,
  type EditorPost,
} from "../mentorBlog";
import "../blog-workspace.css";
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog';

/**
 * إدارة المدوّنة: مراجعة مقالات المرشدين، والمقالات كلها، والتصنيفات.
 *
 * الأدمن هو المراجِع: يقبل المقال فيُنشر، أو يطلب تعديلاً بملاحظة تصل الكاتب.
 * ويكتب مقاله وينشره مباشرة من المحرّر نفسه الذي يكتب به المرشد.
 */

type AdminPost = {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  coverImageUrl: string | null;
  status: BlogPostStatus;
  viewCount: number;
  isFeatured: boolean;
  publishedAt: string | null;
  submittedAt: string | null;
  updatedAt: string;
  reviewNote: string | null;
  revisionSubmittedAt: string | null;
  revisionNote: string | null;
  category: { id: string; name: string } | null;
  author: { id: string; fullName: string; email: string; role: string; avatarUrl: string | null } | null;
};

type Tab = "review" | "all" | "categories";

const NO_POSTS: AdminPost[] = [];

const needsReview = (p: AdminPost) => p.status === "PENDING_REVIEW" || Boolean(p.revisionSubmittedAt);

export function AdminBlog() {
  const posts = useBackendResource<AdminPost[]>({
    path: "/blog/admin/posts",
    initial: NO_POSTS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل مقالات المدونة",
  });
  const queue = posts.data.filter(needsReview);
  const [tab, setTab] = useState<Tab | null>(null);
  const current: Tab = tab ?? (queue.length ? "review" : "all");

  return (
    <Container>
      <div className="bw">
        <PageHeader
          title="إدارة المدونة"
          subtitle="راجع مقالات المرشدين قبل نشرها، واكتب مقالات إترا، ونظّم التصنيفات."
          actions={
            <>
              <Button to="/blog" variant="ghost">
                <Eye size={16} aria-hidden /> المدونة العامة
              </Button>
              <Button to="/admin/blog/new">
                <Plus size={16} aria-hidden /> مقال جديد
              </Button>
            </>
          }
        />
        <div className="bw-tabs" role="tablist" aria-label="أقسام المدونة">
          {(
            [
              ["review", "بانتظار المراجعة", queue.length],
              ["all", "كل المقالات", posts.data.length],
              ["categories", "التصنيفات", null],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={current === key}
              className={current === key ? "is-on" : undefined}
              onClick={() => setTab(key)}
            >
              {label}
              {count !== null ? (
                <span className={`bw-count ${key === "review" && count ? "is-hot" : ""}`.trim()}>
                  {formatArNumber(count)}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {current === "categories" ? (
          <Categories />
        ) : (
          <DashboardResourceState state={posts} emptyTitle="" onRetry={posts.retry}>
            {(rows) =>
              current === "review" ? <ReviewQueue rows={rows.filter(needsReview)} /> : <AllPosts rows={rows} onChanged={posts.retry} />
            }
          </DashboardResourceState>
        )}
      </div>
    </Container>
  );
}

function ReviewQueue({ rows }: { rows: AdminPost[] }) {
  if (!rows.length) {
    return (
      <section className="bw-empty">
        <CheckCircle2 size={28} aria-hidden />
        <h2>لا مقالات بانتظار المراجعة</h2>
        <p>حين يرسل مرشد مقالاً أو تعديلاً يظهر هنا ويصلك إشعار.</p>
      </section>
    );
  }
  const sorted = [...rows].sort(
    (a, b) =>
      new Date(a.revisionSubmittedAt ?? a.submittedAt ?? a.updatedAt).getTime() -
      new Date(b.revisionSubmittedAt ?? b.submittedAt ?? b.updatedAt).getTime(),
  );
  return (
    <ul className="bw-list" aria-label="مقالات بانتظار المراجعة">
      {sorted.map((post) => (
        <li key={post.id} className="bw-row">
          <div className="bw-row__thumb" aria-hidden>
            {post.coverImageUrl ? <img src={post.coverImageUrl} alt="" /> : <FilePenLine size={22} />}
          </div>
          <div className="bw-row__body">
            <div className="bw-row__badges">
              <Badge tone="warning">{post.revisionSubmittedAt ? "تعديل على مقال منشور" : "مقال جديد"}</Badge>
              {post.category ? <span className="bw-chip">{post.category.name}</span> : null}
            </div>
            <h2>
              <Link to={`/admin/blog/${post.id}`}>{post.title}</Link>
            </h2>
            <p className="bw-row__meta bw-row__author">
              {post.author ? (
                <>
                  <Avatar name={post.author.fullName} src={post.author.avatarUrl ?? undefined} size="sm" />
                  {post.author.fullName} · {authorTitle(post.author.role)} ·{" "}
                </>
              ) : null}
              أُرسل {formatPostDate(post.revisionSubmittedAt ?? post.submittedAt)}
            </p>
          </div>
          <div className="bw-row__actions">
            <Button size="sm" to={`/admin/blog/${post.id}`}>
              مراجعة
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

function AllPosts({ rows, onChanged }: { rows: AdminPost[]; onChanged: () => void }) {
  const [status, setStatus] = useState<BlogPostStatus | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const q = query.trim().toLocaleLowerCase("ar");
  const visible = rows.filter(
    (p) =>
      (status === "ALL" || p.status === status) &&
      (!q || [p.title, p.author?.fullName, p.author?.email, p.category?.name].some((f) => (f ?? "").toLocaleLowerCase("ar").includes(q))),
  );

  async function run(id: string, action: () => Promise<unknown>) {
    setBusy(id);
    setError("");
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تنفيذ العملية."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="bw-filters">
        <label className="bw-search">
          <Search size={16} aria-hidden />
          <input type="search" aria-label="ابحث في المقالات" placeholder="العنوان، الكاتب، التصنيف…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select className="etra-input" aria-label="حالة المقال" value={status} onChange={(e) => setStatus(e.target.value as BlogPostStatus | "ALL")}>
          <option value="ALL">كل الحالات</option>
          {(Object.keys(BLOG_STATUS) as BlogPostStatus[]).map((key) => (
            <option key={key} value={key}>
              {BLOG_STATUS[key].text}
            </option>
          ))}
        </select>
      </div>
      {error ? <p className="bw-alert" role="alert">{error}</p> : null}
      {visible.length ? (
        <ul className="bw-list" aria-label="كل المقالات">
          {visible.map((post) => (
            <li key={post.id} className={`bw-row ${post.isFeatured ? "is-featured" : ""}`.trim()}>
              <div className="bw-row__thumb" aria-hidden>
                {post.coverImageUrl ? <img src={post.coverImageUrl} alt="" /> : <FilePenLine size={22} />}
              </div>
              <div className="bw-row__body">
                <div className="bw-row__badges">
                  <Badge tone={BLOG_STATUS[post.status].tone}>{BLOG_STATUS[post.status].text}</Badge>
                  {post.isFeatured ? <Badge tone="brand">⭐ المقال المميّز</Badge> : null}
                  {post.revisionSubmittedAt ? <Badge tone="warning">تعديل بانتظار المراجعة</Badge> : null}
                  {post.category ? <span className="bw-chip">{post.category.name}</span> : null}
                </div>
                <h2>
                  <Link to={`/admin/blog/${post.id}`}>{post.title}</Link>
                </h2>
                <p className="bw-row__meta">
                  {post.author?.fullName ?? "—"} · {authorTitle(post.author?.role)}
                  {post.status === "PUBLISHED" ? ` · نُشر ${formatPostDate(post.publishedAt)} · ${formatArNumber(post.viewCount)} قراءة` : ` · آخر تعديل ${formatPostDate(post.updatedAt)}`}
                </p>
              </div>
              <div className="bw-row__actions">
                <Button size="sm" variant="secondary" to={`/admin/blog/${post.id}`} aria-label={`فتح ${post.title}`}>
                  <Pencil size={14} aria-hidden /> فتح
                </Button>
                {post.status === "PUBLISHED" ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === post.id}
                      aria-pressed={post.isFeatured}
                      aria-label={post.isFeatured ? `إلغاء تمييز ${post.title}` : `تمييز ${post.title}`}
                      onClick={() => void run(post.id, () => backendPatch(`/blog/admin/posts/${post.id}/featured`, { featured: !post.isFeatured }))}
                    >
                      <Star size={14} aria-hidden /> {post.isFeatured ? "إلغاء التمييز" : "تمييز"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy === post.id}
                      onClick={async () => {
                        if ((await confirmDialog(`إلغاء نشر «${post.title}»؟ يعود مسودة ويختفي من المدونة.`)))
                          void run(post.id, () => backendPatch(`/blog/posts/${post.id}`, { status: "DRAFT" }));
                      }}
                    >
                      إلغاء النشر
                    </Button>
                  </>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === post.id}
                  aria-label={`حذف ${post.title}`}
                  onClick={async () => {
                    if ((await confirmDialog(`حذف المقال «${post.title}»؟`))) void run(post.id, () => backendDelete(`/blog/posts/${post.id}`));
                  }}
                >
                  <Trash2 size={14} aria-hidden />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <section className="bw-empty">
          <Inbox size={26} aria-hidden />
          <p>{rows.length ? "لا مقالات مطابقة." : "لا مقالات بعد — ابدأ بمقال جديد."}</p>
        </section>
      )}
    </>
  );
}

function Categories() {
  const categories = useCategories();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      categories.retry();
      return true;
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ التصنيف"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="bw-cats">
      <form
        className="bw-cats__add"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length < 2) return;
          void run(() => backendPost("/blog/admin/categories", { name: name.trim() })).then((ok) => ok && setName(""));
        }}
      >
        <Tags size={18} aria-hidden />
        <input className="etra-input" aria-label="اسم التصنيف الجديد" placeholder="تصنيف جديد، مثلاً: تطوير الويب" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={busy || name.trim().length < 2}>
          إضافة
        </Button>
      </form>
      {error ? <p className="bw-alert" role="alert">{error}</p> : null}
      {categories.data.length ? (
        <ul className="bw-cats__list" aria-label="التصنيفات">
          {categories.data.map((category: BlogCategory) => (
            <li key={category.id}>
              {editing?.id === category.id ? (
                <form
                  className="bw-cats__edit"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(() => backendPatch(`/blog/admin/categories/${category.id}`, { name: editing.name.trim() })).then(
                      (ok) => ok && setEditing(null),
                    );
                  }}
                >
                  <input className="etra-input" aria-label="اسم التصنيف" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus />
                  <Button size="sm" type="submit" disabled={busy}>
                    حفظ
                  </Button>
                  <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(null)}>
                    إلغاء
                  </Button>
                </form>
              ) : (
                <>
                  <strong>{category.name}</strong>
                  <div className="bw-cats__tools">
                    <Button size="sm" variant="ghost" onClick={() => setEditing({ id: category.id, name: category.name })} aria-label={`تعديل ${category.name}`}>
                      <Pencil size={14} aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`حذف ${category.name}`}
                      onClick={async () => {
                        if ((await confirmDialog(`حذف تصنيف «${category.name}»؟ تبقى مقالاته بلا تصنيف.`)))
                          void run(() => backendDelete(`/blog/admin/categories/${category.id}`));
                      }}
                    >
                      <Trash2 size={14} aria-hidden />
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="bw-muted">لا تصنيفات بعد. أضف تصنيفات ليختار منها الكتّاب ويصفّي بها القرّاء.</p>
      )}
    </section>
  );
}

// ───────────────────────────── مقال واحد ─────────────────────────────

type AdminEditorPost = EditorPost & {
  author: { id: string; fullName: string; email: string; role: string; avatarUrl: string | null; bio: string | null } | null;
  isFeatured: boolean;
  viewCount: number;
};

export function AdminBlogEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const categories = useCategories();
  const [post, setPost] = useState<AdminEditorPost | null>(null);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState<BlogDraft>(EMPTY_BLOG_DRAFT);
  const [saved, setSaved] = useState(JSON.stringify(EMPTY_BLOG_DRAFT));
  const [save, setSave] = useState<{ kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date } | { kind: "error"; text: string }>({ kind: "idle" });
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState<"review" | "edit">("review");
  const [reload, setReload] = useState(0);
  const dirty = JSON.stringify(draft) !== saved;
  useUnsavedGuard(dirty);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    backendGet<AdminEditorPost>(`/blog/admin/posts/${id}`)
      .then((value) => {
        if (cancelled) return;
        // المحرّر يحرّر النسخة الحيّة؛ التعديل المقترح يُراجَع لا يُحرَّر.
        const next = draftFromPost({ ...value, editing: null });
        setPost(value);
        setDraft(next);
        setSaved(JSON.stringify(next));
      })
      .catch((err) => !cancelled && setLoadError(backendErrorMessage(err, "تعذّر فتح المقال")));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  const reviewing = Boolean(post && (post.status === "PENDING_REVIEW" || post.revisionSubmittedAt));

  async function persist(status?: "DRAFT" | "PUBLISHED") {
    if (draft.title.trim().length < 3) {
      setSave({ kind: "error", text: "اكتب عنواناً (٣ أحرف على الأقل)." });
      return;
    }
    setSave({ kind: "saving" });
    try {
      const body = { ...draft, ...(status ? { status } : {}) };
      const result = id
        ? await backendPatch<{ id: string }>(`/blog/posts/${id}`, body)
        : await backendPost<{ id: string }>("/blog/posts", { ...body, status: status ?? "DRAFT" });
      setSaved(JSON.stringify(draft));
      setSave({ kind: "saved", at: new Date() });
      if (!id) navigate(`/admin/blog/${result.id}`, { replace: true });
      else setReload((n) => n + 1);
    } catch (err) {
      setSave({ kind: "error", text: backendErrorMessage(err, "تعذّر الحفظ") });
    }
  }

  if (loadError) {
    return (
      <Container>
        <div className="bw-empty">
          <h2>{loadError}</h2>
          <Button to="/admin/blog" variant="secondary">العودة للمدونة</Button>
        </div>
      </Container>
    );
  }
  if (id && !post) {
    return (
      <Container>
        <p className="bw-loading" role="status">جارٍ فتح المقال…</p>
      </Container>
    );
  }

  const published = post?.status === "PUBLISHED";
  const ready = blogPublishIssues(draft).length === 0;

  return (
    <Container>
      <div className="bw bw--editor">
        <nav className="bw-crumbs" aria-label="مسار الصفحة">
          <Link to="/admin/blog">إدارة المدونة</Link> <span aria-hidden>/</span> <span>{post ? post.title : "مقال جديد"}</span>
          {post ? <Badge tone={BLOG_STATUS[post.status].tone}>{BLOG_STATUS[post.status].text}</Badge> : null}
          {reviewing ? (
            <span className="bw-crumbs__switch">
              <button type="button" className={mode === "review" ? "is-on" : undefined} onClick={() => setMode("review")}>
                المراجعة
              </button>
              {post?.status === "PENDING_REVIEW" ? (
                <button type="button" className={mode === "edit" ? "is-on" : undefined} onClick={() => setMode("edit")}>
                  تحرير قبل القبول
                </button>
              ) : null}
            </span>
          ) : null}
        </nav>

        {reviewing && mode === "review" && post ? (
          <ReviewPanel post={post} />
        ) : (
          <BlogEditor
            value={draft}
            onChange={setDraft}
            categories={categories.data}
            onBusyChange={setUploading}
            notice={
              post?.status === "PENDING_REVIEW" ? (
                <p className="bw-banner">تحرّر مقال الكاتب قبل قبوله — احفظ تعديلاتك ثم عُد إلى «المراجعة» لقبوله.</p>
              ) : published ? (
                <p className="bw-banner is-ok">
                  <CheckCircle2 size={16} aria-hidden /> منشور — تعديلاتك هنا تظهر للقرّاء فور الحفظ. <Link to={`/blog/${post?.slug}`}>عرض المقال</Link>
                </p>
              ) : null
            }
            toolbar={
              <>
                <SaveIndicator state={save} dirty={dirty} />
                {published ? (
                  <Button disabled={!dirty || uploading || save.kind === "saving" || !ready} onClick={() => void persist()}>
                    حفظ ونشر التعديلات
                  </Button>
                ) : (
                  <>
                    <Button variant="ghost" disabled={uploading || save.kind === "saving" || (!dirty && Boolean(id))} onClick={() => void persist()}>
                      حفظ كمسودة
                    </Button>
                    {post?.status !== "PENDING_REVIEW" ? (
                      <Button disabled={uploading || save.kind === "saving" || !ready} onClick={() => void persist("PUBLISHED")}>
                        نشر المقال
                      </Button>
                    ) : null}
                  </>
                )}
              </>
            }
          />
        )}
      </div>
    </Container>
  );
}

function ReviewPanel({ post }: { post: AdminEditorPost }) {
  const revision = Boolean(post.revisionSubmittedAt);
  const shown = revision && post.editing ? post.editing : draftFromPost({ ...post, editing: null });
  const issues = useMemo(() => blogPublishIssues(shown), [shown]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const category = post.editing?.categoryId ?? post.categoryId;

  async function decide(decision: "APPROVE" | "REQUEST_CHANGES") {
    setBusy(true);
    setError("");
    try {
      await backendPost(`/blog/admin/posts/${post.id}/review`, { decision, ...(note.trim() ? { note: note.trim() } : {}) });
      setDone(decision === "APPROVE" ? (revision ? "اعتُمد التعديل وظهر للقرّاء." : "نُشر المقال، ووصل الكاتب إشعار.") : "أُعيد المقال للكاتب بملاحظتك.");
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ القرار"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bw-review">
      <article className="bw-review__paper" aria-label="المقال المرسل">
        {shown.coverImageUrl ? <img className="be-preview__cover" src={shown.coverImageUrl} alt="" /> : null}
        <h1>{shown.title}</h1>
        {shown.excerpt ? <p className="be-preview__excerpt">{shown.excerpt}</p> : null}
        {shown.blocks.length ? <BlogBlocks blocks={shown.blocks} /> : <PlainProse source={post.content} />}
      </article>
      <aside className="bw-review__side" aria-label="قرار المراجعة">
        <section className="be-card">
          <h3>{revision ? "تعديل على مقال منشور" : "مقال جديد"}</h3>
          {post.author ? (
            <div className="bw-author">
              <Avatar name={post.author.fullName} src={post.author.avatarUrl ?? undefined} size="md" />
              <div>
                <strong>{post.author.fullName}</strong>
                <small>{authorTitle(post.author.role)} · {post.author.email}</small>
              </div>
            </div>
          ) : null}
          <p className="bw-muted">
            أُرسل {formatPostDate(post.revisionSubmittedAt ?? post.submittedAt)}
            {category ? "" : " · بلا تصنيف"}
          </p>
          {revision ? <p className="bw-muted">القرّاء يرون النسخة المنشورة حتى تعتمد التعديل.</p> : null}
        </section>
        <section className="be-card">
          <h3>{issues.length ? <><MessageSquareWarning size={16} aria-hidden /> ينقصه</> : <><CheckCircle2 size={16} aria-hidden /> مكتمل</>}</h3>
          {issues.length ? (
            <ul className="be-issues">
              {issues.slice(0, 6).map((issue, i) => (
                <li key={i}>{issue.message}</li>
              ))}
            </ul>
          ) : (
            <p className="be-ready">العنوان والملخّص والغلاف والطول مستوفاة.</p>
          )}
        </section>
        <section className="be-card">
          <h3>قرارك</h3>
          {done ? (
            <>
              <p className="be-ready" role="status">{done}</p>
              <div className="bw-decide">
                <Button variant="secondary" to="/admin/blog">العودة للمدونة</Button>
                {done.startsWith("نُشر") || done.startsWith("اعتُمد") ? (
                  <Button variant="ghost" to={`/blog/${post.slug}`}>عرض المقال</Button>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <label className="bw-note">
                <span>ملاحظة للكاتب</span>
                <textarea
                  className="etra-input"
                  rows={4}
                  maxLength={1000}
                  placeholder="مطلوبة عند طلب التعديل: ما الذي يحتاج تغييراً؟"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              {error ? <p className="bw-alert" role="alert">{error}</p> : null}
              <div className="bw-decide">
                <Button disabled={busy || issues.length > 0} onClick={() => void decide("APPROVE")}>
                  <CheckCircle2 size={16} aria-hidden /> {revision ? "اعتماد التعديل" : "قبول ونشر"}
                </Button>
                <Button variant="secondary" disabled={busy || !note.trim()} onClick={() => void decide("REQUEST_CHANGES")}>
                  طلب تعديل
                </Button>
              </div>
            </>
          )}
        </section>
      </aside>
    </div>
  );
}
