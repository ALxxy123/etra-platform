import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  CalendarClock,
  CheckCircle2,
  Eye,
  FilePenLine,
  MessageSquareWarning,
  PenSquare,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Undo2,
} from 'lucide-react'
import { blogPublishIssues, type BlogBlock } from '@etra/validators'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import {
  BlogEditor,
  EMPTY_BLOG_DRAFT,
  blocksFromLegacy,
  type BlogDraft,
} from '../components/BlogEditor/BlogEditor'
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPost,
  backendPut,
} from '../lib/backendClient'
import { BLOG_STATUS, formatPostDate, type BlogCategory, type BlogPostStatus } from '../lib/blogData'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './blog-workspace.css'
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

/**
 * مدوّنة المرشد — يكتب مقاله بالكتل، ويرسله للمراجعة، ولا يُنشر إلا بعد موافقة
 * الأدمن. وتعديله على مقال منشور يبقى خاصاً به حتى يُعتمد.
 */

export type EditorPost = {
  id: string
  title: string
  slug: string
  excerpt: string
  coverImageUrl: string
  categoryId: string | null
  status: BlogPostStatus
  blocks: BlogBlock[] | null
  content: string
  publishedAt: string | null
  submittedAt: string | null
  reviewNote: string | null
  revisionSubmittedAt: string | null
  revisionNote: string | null
  hasRevision: boolean
  updatedAt: string
  editing?: Omit<BlogDraft, 'blocks'> & { blocks: BlogBlock[] } | null
}

type MinePost = {
  id: string
  title: string
  slug: string
  excerpt: string | null
  coverImageUrl: string | null
  status: BlogPostStatus
  viewCount: number
  publishedAt: string | null
  submittedAt: string | null
  updatedAt: string
  reviewNote: string | null
  revisionSubmittedAt: string | null
  revisionNote: string | null
  revision: unknown
  category: { id: string; name: string } | null
}

const NO_POSTS: MinePost[] = []
const NO_CATEGORIES: BlogCategory[] = []

/** نسخة المحرّر من المقال — من التعديل المقترح إن وُجد، ومن النصّ القديم كتلاً. */
export function draftFromPost(post: EditorPost): BlogDraft {
  const source = post.editing ?? post
  return {
    title: source.title ?? '',
    excerpt: source.excerpt ?? '',
    coverImageUrl: source.coverImageUrl ?? '',
    categoryId: source.categoryId ?? null,
    blocks: source.blocks ?? blocksFromLegacy(post.content),
  }
}

// ───────────────────────────── القائمة ─────────────────────────────

export function MentorBlogList() {
  const posts = useBackendResource<MinePost[]>({
    path: '/blog/mine',
    initial: NO_POSTS,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل مقالاتك',
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const counts = useMemo(() => {
    const rows = posts.data
    return {
      published: rows.filter((p) => p.status === 'PUBLISHED').length,
      review: rows.filter((p) => p.status === 'PENDING_REVIEW' || p.revisionSubmittedAt).length,
      drafts: rows.filter((p) => p.status === 'DRAFT' || p.status === 'CHANGES_REQUESTED').length,
      views: rows.reduce((sum, p) => sum + (p.viewCount ?? 0), 0),
    }
  }, [posts.data])

  async function remove(post: MinePost) {
    if (!(await confirmDialog(`حذف «${post.title}» نهائياً؟`))) return
    setBusy(post.id)
    setError('')
    try {
      await backendDelete(`/blog/mine/${post.id}`)
      posts.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حذف المقال'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Container>
      <div className="bw">
        <PageHeader
          title="مدونتي"
          subtitle="اكتب ما تعرفه لطلاب إترا — يراجع الفريق كل مقال قبل نشره."
          actions={
            <Button to="/mentor/blog/new">
              <Plus size={16} aria-hidden /> مقال جديد
            </Button>
          }
        />
        <DashboardResourceState state={posts} emptyTitle="" onRetry={posts.retry}>
          {(rows) => (
            <>
              <section className="bw-stats" aria-label="ملخص مقالاتك">
                <Stat icon={<CheckCircle2 size={18} />} label="منشورة" value={counts.published} />
                <Stat icon={<CalendarClock size={18} />} label="قيد المراجعة" value={counts.review} />
                <Stat icon={<FilePenLine size={18} />} label="مسودات" value={counts.drafts} />
                <Stat icon={<Eye size={18} />} label="مجموع القراءات" value={counts.views} />
              </section>
              {error ? <p className="bw-alert" role="alert">{error}</p> : null}
              {rows.length ? (
                <ul className="bw-list" aria-label="مقالاتي">
                  {rows.map((post) => {
                    const status = BLOG_STATUS[post.status]
                    return (
                      <li key={post.id} className="bw-row">
                        <div className="bw-row__thumb" aria-hidden>
                          {post.coverImageUrl ? <img src={post.coverImageUrl} alt="" /> : <PenSquare size={22} />}
                        </div>
                        <div className="bw-row__body">
                          <div className="bw-row__badges">
                            <Badge tone={status.tone}>{status.text}</Badge>
                            {post.revisionSubmittedAt ? <Badge tone="warning">تعديل قيد المراجعة</Badge> : post.revision ? <Badge tone="gray">تعديل غير مُرسل</Badge> : null}
                            {post.category ? <span className="bw-chip">{post.category.name}</span> : null}
                          </div>
                          <h2>
                            <Link to={`/mentor/blog/${post.id}`}>{post.title}</Link>
                          </h2>
                          <p className="bw-row__meta">
                            {post.status === 'PUBLISHED'
                              ? `نُشر ${formatPostDate(post.publishedAt)} · ${formatArNumber(post.viewCount)} قراءة`
                              : post.status === 'PENDING_REVIEW'
                                ? `أُرسل ${formatPostDate(post.submittedAt)}`
                                : `آخر تعديل ${formatPostDate(post.updatedAt)}`}
                          </p>
                          {post.status === 'CHANGES_REQUESTED' && post.reviewNote ? (
                            <p className="bw-row__note">
                              <MessageSquareWarning size={15} aria-hidden /> {post.reviewNote}
                            </p>
                          ) : null}
                          {post.revisionNote && !post.revisionSubmittedAt ? (
                            <p className="bw-row__note">
                              <MessageSquareWarning size={15} aria-hidden /> ملاحظة على تعديلك: {post.revisionNote}
                            </p>
                          ) : null}
                        </div>
                        <div className="bw-row__actions">
                          <Button size="sm" variant="secondary" to={`/mentor/blog/${post.id}`}>
                            تحرير
                          </Button>
                          {post.status === 'PUBLISHED' ? (
                            <Button size="sm" variant="ghost" to={`/blog/${post.slug}`}>
                              عرض
                            </Button>
                          ) : (
                            <Button size="sm" variant="ghost" disabled={busy === post.id} onClick={() => void remove(post)} aria-label={`حذف ${post.title}`}>
                              حذف
                            </Button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <section className="bw-empty">
                  <Sparkles size={28} aria-hidden />
                  <h2>شارك خبرتك بأول مقال</h2>
                  <p>اكتب عن مسارك، أو مفهوم يحتار فيه طلابك، أو تجربة مشروع حقيقي.</p>
                  <ol className="bw-steps">
                    <li><strong>اكتب</strong> بفقرات وعناوين وصور في المكان الذي تريده.</li>
                    <li><strong>أرسل للمراجعة</strong> — يقرؤه فريق إترا ويقبله أو يقترح تعديلاً.</li>
                    <li><strong>يُنشر باسمك</strong> في مدونة إترا ويصلك إشعار.</li>
                  </ol>
                  <Button to="/mentor/blog/new">
                    <Plus size={16} aria-hidden /> ابدأ الكتابة
                  </Button>
                </section>
              )}
            </>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <div className="bw-stat">
      <span aria-hidden>{icon}</span>
      <strong>{formatArNumber(value)}</strong>
      <small>{label}</small>
    </div>
  )
}

// ───────────────────────────── المحرّر ─────────────────────────────

type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; at: Date } | { kind: 'error'; text: string }

export function useCategories() {
  return useBackendResource<BlogCategory[]>({
    path: '/blog/categories',
    initial: NO_CATEGORIES,
    auth: false,
    isEmpty: () => false,
    errorMessage: '',
  })
}

/** يحذّر قبل مغادرة الصفحة وفيها ما لم يُحفظ. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}

export function SaveIndicator({ state, dirty }: { state: SaveState; dirty: boolean }) {
  const text =
    state.kind === 'saving'
      ? 'جارٍ الحفظ…'
      : state.kind === 'error'
        ? state.text
        : dirty
          ? 'تغييرات غير محفوظة'
          : state.kind === 'saved'
            ? `حُفظ ${new Intl.DateTimeFormat('ar-SA', { timeStyle: 'short' }).format(state.at)}`
            : ''
  return text ? (
    <span className={`bw-save ${state.kind === 'error' ? 'is-error' : dirty ? 'is-dirty' : ''}`.trim()} role="status">
      {text}
    </span>
  ) : null
}

export function MentorBlogEditor() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const categories = useCategories()
  const [post, setPost] = useState<EditorPost | null>(null)
  const [loadError, setLoadError] = useState('')
  const [draft, setDraft] = useState<BlogDraft>(EMPTY_BLOG_DRAFT)
  const [saved, setSaved] = useState(JSON.stringify(EMPTY_BLOG_DRAFT))
  const [save, setSave] = useState<SaveState>({ kind: 'idle' })
  const [uploading, setUploading] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [acting, setActing] = useState(false)
  const savingRef = useRef(false)

  const snapshot = JSON.stringify(draft)
  const dirty = snapshot !== saved
  useUnsavedGuard(dirty)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    backendGet<EditorPost>(`/blog/mine/${id}`)
      .then((value) => {
        if (cancelled) return
        const next = draftFromPost(value)
        setPost(value)
        setDraft(next)
        setSaved(JSON.stringify(next))
      })
      .catch((err) => !cancelled && setLoadError(backendErrorMessage(err, 'تعذّر فتح المقال')))
    return () => {
      cancelled = true
    }
  }, [id])

  const persist = useCallback(
    async (manual: boolean): Promise<EditorPost | null> => {
      if (savingRef.current) return null
      if (draft.title.trim().length < 3) {
        if (manual) setSave({ kind: 'error', text: 'اكتب عنواناً (٣ أحرف على الأقل) لحفظ المسودة.' })
        return null
      }
      savingRef.current = true
      setSave({ kind: 'saving' })
      const body = snapshot
      try {
        const result = id
          ? await backendPut<EditorPost>(`/blog/mine/${id}`, draft)
          : await backendPost<EditorPost>('/blog/mine', draft)
        setSaved(body)
        setPost((current) => ({ ...result, editing: current?.editing ?? null }))
        setSave({ kind: 'saved', at: new Date() })
        if (!id) navigate(`/mentor/blog/${result.id}`, { replace: true })
        return result
      } catch (err) {
        setSave({ kind: 'error', text: backendErrorMessage(err, 'تعذّر الحفظ — تحقّق من الاتصال.') })
        return null
      } finally {
        savingRef.current = false
      }
    },
    [draft, id, navigate, snapshot],
  )

  // حفظ تلقائي بعد توقّف الكتابة — للمقال المحفوظ مرة على الأقل.
  useEffect(() => {
    if (!id || !dirty || uploading || save.kind === 'saving') return
    const timer = window.setTimeout(() => void persist(false), 3500)
    return () => window.clearTimeout(timer)
  }, [id, dirty, uploading, persist, save.kind, snapshot])

  async function act(path: string, success: string, method: 'post' | 'delete' = 'post') {
    setActing(true)
    setNotice(null)
    try {
      if (dirty && method === 'post') {
        const ok = await persist(true)
        if (!ok) return
      }
      const result =
        method === 'post' ? await backendPost<EditorPost>(path, {}) : await backendDelete<EditorPost>(path)
      if (method === 'delete') {
        // التخلّي عن التعديل يعيد المحرّر إلى النسخة المنشورة.
        const fresh = await backendGet<EditorPost>(`/blog/mine/${result.id}`)
        const next = draftFromPost(fresh)
        setPost(fresh)
        setDraft(next)
        setSaved(JSON.stringify(next))
      } else {
        setPost((current) => ({ ...result, editing: current?.editing ?? null }))
      }
      setNotice({ tone: 'ok', text: success })
    } catch (err) {
      setNotice({ tone: 'error', text: backendErrorMessage(err, 'تعذّر تنفيذ الطلب') })
    } finally {
      setActing(false)
    }
  }

  if (loadError) {
    return (
      <Container>
        <div className="bw-empty">
          <h2>{loadError}</h2>
          <Button to="/mentor/blog" variant="secondary">العودة لمقالاتي</Button>
        </div>
      </Container>
    )
  }
  if (id && !post) {
    return (
      <Container>
        <p className="bw-loading" role="status">جارٍ فتح المقال…</p>
      </Container>
    )
  }

  const status = post?.status ?? 'DRAFT'
  const ready = blogPublishIssues(draft).length === 0
  const published = status === 'PUBLISHED'
  const revisionPending = Boolean(post?.revisionSubmittedAt)
  const hasRevision = Boolean(post?.hasRevision) || (published && dirty)

  const primary = (() => {
    if (!post) return null
    if (status === 'PENDING_REVIEW')
      return (
        <Button variant="secondary" disabled={acting} onClick={() => void act(`/blog/mine/${post.id}/withdraw`, 'سُحب المقال من المراجعة — يمكنك تعديله ثم إعادة إرساله.')}>
          <Undo2 size={16} aria-hidden /> سحب من المراجعة
        </Button>
      )
    if (published && revisionPending)
      return (
        <Button variant="secondary" disabled={acting} onClick={() => void act(`/blog/mine/${post.id}/withdraw`, 'سُحب التعديل من المراجعة.')}>
          <Undo2 size={16} aria-hidden /> سحب التعديل
        </Button>
      )
    if (published)
      return (
        <Button disabled={acting || !hasRevision || !ready || uploading} onClick={() => void act(`/blog/mine/${post.id}/submit`, 'أُرسل تعديلك للمراجعة. يبقى المنشور كما هو حتى يُعتمد.')}>
          <Send size={16} aria-hidden /> إرسال التعديل للمراجعة
        </Button>
      )
    return (
      <Button disabled={acting || !ready || uploading} title={ready ? undefined : 'أكمل ما في «قبل الإرسال»'} onClick={() => void act(`/blog/mine/${post.id}/submit`, 'أُرسل مقالك للمراجعة. يصلك إشعار بالقرار.')}>
        <Send size={16} aria-hidden /> إرسال للمراجعة
      </Button>
    )
  })()

  return (
    <Container>
      <div className="bw bw--editor">
        <nav className="bw-crumbs" aria-label="مسار الصفحة">
          <Link to="/mentor/blog">مدونتي</Link> <span aria-hidden>/</span>{' '}
          <span>{post ? post.title : 'مقال جديد'}</span>
          {post ? <Badge tone={BLOG_STATUS[status].tone}>{BLOG_STATUS[status].text}</Badge> : null}
        </nav>
        <BlogEditor
          value={draft}
          onChange={setDraft}
          categories={categories.data}
          onBusyChange={setUploading}
          toolbar={
            <>
              <SaveIndicator state={save} dirty={dirty} />
              <Button variant="ghost" disabled={!dirty || uploading || save.kind === 'saving'} onClick={() => void persist(true)}>
                {post ? (published ? 'حفظ التعديل' : 'حفظ') : 'حفظ المسودة'}
              </Button>
              {primary}
            </>
          }
          notice={
            <>
              {notice ? (
                <p className={`bw-banner ${notice.tone === 'error' ? 'is-error' : 'is-ok'}`} role="status">
                  {notice.text}
                </p>
              ) : null}
              <StatusBanner post={post} dirty={dirty} onDiscard={() => post && void act(`/blog/mine/${post.id}/revision`, 'تُجوهل التعديل — عاد المحرّر إلى النسخة المنشورة.', 'delete')} />
            </>
          }
        />
      </div>
    </Container>
  )
}

function StatusBanner({ post, dirty, onDiscard }: { post: EditorPost | null; dirty: boolean; onDiscard: () => void }) {
  if (!post) {
    return (
      <p className="bw-banner">
        <ShieldCheck size={16} aria-hidden /> اكتب مقالك وأرسله للمراجعة — لا يُنشر قبل موافقة فريق إترا. تُحفظ المسودة تلقائياً بعد أول حفظ.
      </p>
    )
  }
  if (post.status === 'CHANGES_REQUESTED') {
    return (
      <div className="bw-banner is-warn" role="note">
        <MessageSquareWarning size={18} aria-hidden />
        <div>
          <strong>طلب فريق إترا تعديلات قبل النشر</strong>
          <p>{post.reviewNote}</p>
        </div>
      </div>
    )
  }
  if (post.status === 'PENDING_REVIEW') {
    return (
      <p className="bw-banner">
        <CalendarClock size={16} aria-hidden /> المقال عند فريق إترا للمراجعة منذ {formatPostDate(post.submittedAt)}. تعديلاتك الآن تُحفظ ويراها المراجِع.
      </p>
    )
  }
  if (post.status === 'PUBLISHED') {
    if (post.revisionSubmittedAt)
      return (
        <p className="bw-banner">
          <CalendarClock size={16} aria-hidden /> تعديلك قيد المراجعة — القرّاء يرون النسخة المنشورة حتى يُعتمد.
        </p>
      )
    if (post.hasRevision || dirty)
      return (
        <div className="bw-banner is-warn" role="note">
          <FilePenLine size={18} aria-hidden />
          <div>
            <strong>تعديل على مقال منشور</strong>
            <p>
              {post.revisionNote ? `ملاحظة المراجِع: ${post.revisionNote} — ` : ''}تعديلاتك محفوظة لك وحدك ولن تظهر للقرّاء حتى ترسلها وتُعتمد.
            </p>
          </div>
          {post.hasRevision ? (
            <button type="button" className="bw-link" onClick={onDiscard}>
              تجاهل التعديل
            </button>
          ) : null}
        </div>
      )
    return (
      <p className="bw-banner is-ok">
        <CheckCircle2 size={16} aria-hidden /> منشور منذ {formatPostDate(post.publishedAt)} — <Link to={`/blog/${post.slug}`}>عرض المقال</Link>. أي تعديل الآن يمرّ بالمراجعة.
      </p>
    )
  }
  return null
}
