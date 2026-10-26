import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, Clock3, Link2, PenLine, Search, Share2, X } from 'lucide-react'
import { blogOutline } from '@etra/validators'
import { Avatar } from '../components/Avatar/Avatar'
import { BlogBlocks, headingAnchor } from '../components/BlogBlocks/BlogBlocks'
import { Container } from '../components/Container/Container'
import { PlainProse } from '../components/PlainProse/PlainProse'
import { backendErrorMessage, backendPost } from '../lib/backendClient'
import {
  EMPTY_BLOG_PAGE,
  authorTitle,
  formatPostDate,
  postCover,
  postSummary,
  readingMinutes,
  type ApiBlogPost,
  type BlogCategory,
  type BlogPage,
} from '../lib/blogData'
import { isEtraSessionAuthed, readEtraRole } from '../lib/cartStorage'
import { copyText } from '../lib/clipboard'
import { formatArNumber } from '../lib/formatAr'
import { usePublicSettings } from '../lib/publicSettings'
import { useBackendResource } from '../lib/useBackendResource'
import './blog-page.css'

/**
 * المدوّنة العامة — من الخادم لا من بيانات ثابتة.
 *
 * يكتب فيها مرشدو إترا وفريقها، ولا يصل القارئ إلا ما راجعه الفريق. والمقال
 * كتل يرتّبها كاتبه (فقرات وعناوين وصور بتعليقها ومعارض واقتباسات وشيفرة)،
 * تُرسم هنا بالمكوّن نفسه الذي رأى به الكاتب معاينته.
 *
 * والتصفية في الرابط (`?q=` و`?category=` و`?author=` و`?page=`): نتيجة بحث
 * أو صفحة مقالات كاتب يمكن مشاركتها، وزرّ الرجوع يعيد القارئ إلى حيث كان.
 */

const BLOG_PAGE_SIZE = 9
const NO_CATEGORIES: BlogCategory[] = []

function setMeta(selector: string, attr: 'name' | 'property', key: string, content: string) {
  let tag = document.querySelector<HTMLMetaElement>(selector)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attr, key)
    document.head.appendChild(tag)
  }
  tag.content = content
}

function useSeo(title: string | null, description: string | null) {
  useEffect(() => {
    if (!title) return
    const prev = document.title
    document.title = title
    if (description) setMeta('meta[name="description"]', 'name', 'description', description)
    return () => {
      document.title = prev
    }
  }, [title, description])
}

function minutesLabel(post: ApiBlogPost): string {
  return `${formatArNumber(readingMinutes(post.content))} د قراءة`
}

// ───────────────────────────── القائمة ─────────────────────────────

export function BlogListPage() {
  useSeo(
    'مدونة إترا | مقالات تقنية من مرشدين يعملون في الميدان',
    'مقالات عربية في البرمجة والبيانات والتصميم والمسار المهني، يكتبها مرشدو إترا — المرشدون الذين يعلّمونك.',
  )
  const [params, setParams] = useSearchParams()
  const search = params.get('q')?.trim() ?? ''
  const categoryId = params.get('category')
  const authorId = params.get('author')
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [draft, setDraft] = useState(search)
  useEffect(() => setDraft(search), [search])
  // دعوة «انضم كمرشد» تختفي حين يُغلق الأدمن تسجيل المرشدين؛ المرشد المسجَّل يبقى له «اكتب مقالاً».
  const publicSettings = usePublicSettings()
  const isMentor = isEtraSessionAuthed() && readEtraRole() === 'mentor'
  const showWriteBanner =
    isMentor || publicSettings.loading || publicSettings.settings['registration.mentorOpen']

  const filtered = Boolean(search || categoryId || authorId)

  const categories = useBackendResource<BlogCategory[]>({
    path: '/blog/categories',
    initial: NO_CATEGORIES,
    auth: false,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: '',
  })
  const featured = useBackendResource<ApiBlogPost | null>({
    path: filtered ? null : '/blog/featured',
    initial: null,
    auth: false,
    isEmpty: (value) => !value,
    errorMessage: '',
  })
  const featuredPost = !filtered && featured.status === 'success' ? featured.data : null
  const waitingFeatured = !filtered && featured.status === 'loading'

  const query = new URLSearchParams({ page: String(page), pageSize: String(BLOG_PAGE_SIZE) })
  if (categoryId) query.set('categoryId', categoryId)
  if (authorId) query.set('authorId', authorId)
  if (search) query.set('search', search)
  // المقال المميّز لا يتكرّر في الشبكة — في كل الصفحات، فلا يختلّ الترقيم.
  if (featuredPost) query.set('exclude', featuredPost.id)

  const posts = useBackendResource<BlogPage>({
    path: waitingFeatured ? null : `/blog/posts?${query.toString()}`,
    initial: EMPTY_BLOG_PAGE,
    auth: false,
    isEmpty: (data) => data.items.length === 0,
    errorMessage: 'تعذّر تحميل المقالات. حاول مجدداً.',
  })

  const items = posts.data.items
  const totalPages = Math.max(1, posts.data.totalPages || 1)
  const authorName = authorId ? items.find((p) => p.author?.id === authorId)?.author?.fullName : null
  const categoryName = categoryId ? categories.data.find((c) => c.id === categoryId)?.name : null
  const loading = waitingFeatured || posts.status === 'loading'

  function update(next: Record<string, string | null>) {
    const merged = new URLSearchParams(params)
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value)
      else merged.delete(key)
    }
    if (!('page' in next)) merged.delete('page')
    setParams(merged)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    update({ q: draft.trim() || null })
  }

  const role = readEtraRole()
  const authed = isEtraSessionAuthed()

  return (
    <div className="blog-page">
      <header className="bl-hero">
        <Container>
          <div className="bl-hero__inner">
            <p className="bl-eyebrow">مدونة إترا</p>
            <h1>معرفة تقنية يكتبها من يعمل بها</h1>
            <p className="bl-hero__lead">
              مقالات عربية في البرمجة والبيانات والتصميم والمسار المهني — يكتبها مرشدو إترا،
              المرشدون الذين يعلّمونك.
            </p>
            <form className="bl-search" role="search" onSubmit={submit}>
              <Search size={18} aria-hidden />
              <label className="visually-hidden" htmlFor="blog-search">
                ابحث في المقالات
              </label>
              <input
                id="blog-search"
                type="search"
                value={draft}
                placeholder="ابحث عن موضوع، أداة، أو مهارة…"
                onChange={(event) => setDraft(event.target.value)}
              />
              <button type="submit">بحث</button>
            </form>
          </div>
        </Container>
      </header>

      <div className="bl-main">
        <Container>
          {featuredPost && page === 1 ? <FeaturedCard post={featuredPost} /> : null}

          <div className="bl-toolbar">
            {categories.status === 'success' && categories.data.length ? (
              <div className="bl-chips" role="group" aria-label="تصنيفات">
                <button type="button" className={!categoryId ? 'is-on' : undefined} aria-pressed={!categoryId} onClick={() => update({ category: null })}>
                  الكل
                </button>
                {categories.data.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className={categoryId === category.id ? 'is-on' : undefined}
                    aria-pressed={categoryId === category.id}
                    onClick={() => update({ category: category.id })}
                  >
                    {category.name}
                  </button>
                ))}
              </div>
            ) : null}
            {filtered ? (
              <div className="bl-filters" role="status">
                {search ? (
                  <FilterPill label={`بحث: «${search}»`} onClear={() => update({ q: null })} />
                ) : null}
                {categoryName ? <FilterPill label={categoryName} onClear={() => update({ category: null })} /> : null}
                {authorId ? (
                  <FilterPill label={`بقلم ${authorName ?? 'الكاتب'}`} onClear={() => update({ author: null })} />
                ) : null}
                {posts.status === 'success' ? <span>{formatArNumber(posts.data.total)} مقال</span> : null}
              </div>
            ) : null}
          </div>

          {loading ? (
            <ul className="bl-grid" aria-hidden>
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className="bl-skeleton" />
              ))}
            </ul>
          ) : posts.status === 'error' ? (
            <div className="bl-empty" role="alert">
              <p>{posts.error}</p>
              <button type="button" onClick={posts.retry}>
                إعادة المحاولة
              </button>
            </div>
          ) : items.length === 0 ? (
            featuredPost && !filtered ? null : (
              <div className="bl-empty" role="status">
                <p>{filtered ? 'لا مقال يطابق بحثك — جرّب كلمة أخرى أو تصنيفاً آخر.' : 'لا توجد مقالات منشورة بعد.'}</p>
                {filtered ? (
                  <button type="button" onClick={() => setParams(new URLSearchParams())}>
                    عرض كل المقالات
                  </button>
                ) : null}
              </div>
            )
          ) : (
            <ul className="bl-grid" aria-label="قائمة المقالات">
              {items.map((item) => (
                <li key={item.id}>
                  <PostCard post={item} />
                </li>
              ))}
            </ul>
          )}

          {totalPages > 1 ? (
            <nav className="bl-pagination" aria-label="ترقيم صفحات المدونة">
              <button type="button" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>
                السابق
              </button>
              <ol>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                  <li key={n}>
                    <button
                      type="button"
                      className={n === page ? 'is-on' : undefined}
                      onClick={() => update({ page: n === 1 ? null : String(n) })}
                      aria-current={n === page ? 'page' : undefined}
                    >
                      {formatArNumber(n)}
                    </button>
                  </li>
                ))}
              </ol>
              <button type="button" disabled={page >= totalPages} onClick={() => update({ page: String(page + 1) })}>
                التالي
              </button>
            </nav>
          ) : null}

          {showWriteBanner ? (
          <section className="bl-write" aria-label="اكتب في مدونة إترا">
            <PenLine size={26} aria-hidden />
            <div>
              <h2>مرشد في إترا؟ شارك ما تعرفه</h2>
              <p>اكتب مقالاً بعناوينه وصوره من لوحتك، ويُنشر باسمك في مدونة إترا.</p>
            </div>
            <Link className="landing-cta-pill" to={authed && role === 'mentor' ? '/mentor/blog/new' : '/mentor-join'}>
              {authed && role === 'mentor' ? 'اكتب مقالاً' : 'انضم كمرشد'}
            </Link>
          </section>
          ) : null}
        </Container>
      </div>
    </div>
  )
}

function FilterPill({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="bl-pill">
      {label}
      <button type="button" onClick={onClear} aria-label={`إزالة: ${label}`}>
        <X size={13} aria-hidden />
      </button>
    </span>
  )
}

function AuthorLine({ post }: { post: ApiBlogPost }) {
  const name = post.author?.fullName
  return (
    <span className="bl-author">
      {name ? <Avatar name={name} src={post.author?.avatarUrl ?? undefined} size="sm" /> : null}
      <span>
        {name ? <strong>{name}</strong> : null}
        <small>
          {formatPostDate(post.publishedAt)} · {minutesLabel(post)}
        </small>
      </span>
    </span>
  )
}

function FeaturedCard({ post }: { post: ApiBlogPost }) {
  return (
    <article className="bl-featured" aria-labelledby="bl-featured-title">
      <Link to={`/blog/${post.slug}`} className="bl-featured__media" tabIndex={-1} aria-hidden>
        <img src={postCover(post)} alt="" loading="eager" width={1200} height={675} />
      </Link>
      <div className="bl-featured__body">
        <div className="bl-featured__tags">
          <span className="bl-tag bl-tag--star">مقال مميّز</span>
          {post.category?.name ? <span className="bl-tag">{post.category.name}</span> : null}
        </div>
        <h2 id="bl-featured-title">
          <Link to={`/blog/${post.slug}`}>{post.title}</Link>
        </h2>
        <p>{postSummary(post, 220)}</p>
        <div className="bl-featured__foot">
          <AuthorLine post={post} />
          <Link to={`/blog/${post.slug}`} className="bl-read">
            اقرأ المقال <ArrowLeft size={16} aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  )
}

function PostCard({ post }: { post: ApiBlogPost }) {
  return (
    <article className="bl-card">
      <Link to={`/blog/${post.slug}`} className="bl-card__link">
        <div className="bl-card__media">
          <img src={postCover(post)} alt="" loading="lazy" width={800} height={450} />
          {post.category?.name ? <span className="bl-tag bl-tag--on-image">{post.category.name}</span> : null}
        </div>
        <div className="bl-card__body">
          <h3>{post.title}</h3>
          <p>{postSummary(post, 150)}</p>
        </div>
      </Link>
      <div className="bl-card__foot">
        <AuthorLine post={post} />
      </div>
    </article>
  )
}

// ───────────────────────────── المقال ─────────────────────────────

export function BlogDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const post = useBackendResource<ApiBlogPost | null>({
    path: slug ? `/blog/posts/${encodeURIComponent(slug)}` : null,
    initial: null,
    auth: false,
    isEmpty: (value) => value === null,
    errorMessage: 'تعذّر تحميل المقال. حاول مجدداً.',
  })
  const article = post.status === 'success' ? post.data : null
  useSeo(article ? `${article.title} | مدونة إترا` : null, article ? postSummary(article, 160) : null)

  if (post.status === 'loading') {
    return (
      <div className="blog-page">
        <Container>
          <div className="br-loading" role="status" aria-live="polite">
            <span className="br-loading__line" />
            <span className="br-loading__line br-loading__line--short" />
            <span className="br-loading__cover" />
            <span className="visually-hidden">جارٍ تحميل المقال…</span>
          </div>
        </Container>
      </div>
    )
  }

  if (!article) {
    return (
      <Container style={{ paddingBlock: 64 }}>
        <div className="bl-empty" role="status">
          <h1>المقال غير متوفر</h1>
          <p>ربما تغيّر الرابط أو لم يعد المقال منشوراً.</p>
          <Link className="landing-cta-pill" to="/blog">
            العودة للمدونة
          </Link>
        </div>
      </Container>
    )
  }

  return <Article article={article} />
}

function Article({ article }: { article: ApiBlogPost }) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const outline = useMemo(() => (article.blocks ? blogOutline(article.blocks) : []), [article.blocks])
  const active = useActiveHeading(outline.map((o) => headingAnchor(o.id)))
  const author = article.author

  return (
    <div className="blog-page br">
      <ReadingProgress target={bodyRef} />
      <header className="br-head">
        <Container>
          <nav className="br-crumbs" aria-label="مسار الصفحة">
            <Link to="/blog">المدونة</Link>
            {article.category ? (
              <>
                <span aria-hidden>‹</span>
                <Link to={`/blog?category=${article.category.id}`}>{article.category.name}</Link>
              </>
            ) : null}
          </nav>
          <h1 className="br-title">{article.title}</h1>
          {article.excerpt ? <p className="br-lead">{article.excerpt}</p> : null}
          <div className="br-meta">
            {author?.fullName ? (
              <span className="br-meta__author">
                <Avatar name={author.fullName} src={author.avatarUrl ?? undefined} size="md" />
                <span>
                  <strong>{author.fullName}</strong>
                  <small>{authorTitle(author.role)}</small>
                </span>
              </span>
            ) : null}
            <span className="br-meta__facts">
              <span>{formatPostDate(article.publishedAt)}</span>
              <span>
                <Clock3 size={14} aria-hidden /> {minutesLabel(article)}
              </span>
            </span>
          </div>
        </Container>
      </header>

      <Container>
        <figure className="br-cover">
          <img src={postCover(article)} alt="" loading="eager" width={1600} height={900} />
        </figure>

        <div className={`br-layout ${outline.length >= 2 ? 'has-toc' : ''}`.trim()}>
          {outline.length >= 2 ? (
            <aside className="br-toc" aria-label="في هذا المقال">
              <p>في هذا المقال</p>
              <ol>
                {outline.map((item) => (
                  <li key={item.id} className={`lvl-${item.level} ${active === headingAnchor(item.id) ? 'is-on' : ''}`.trim()}>
                    <a href={`#${headingAnchor(item.id)}`}>{item.text}</a>
                  </li>
                ))}
              </ol>
            </aside>
          ) : null}
          <div className="br-body" ref={bodyRef}>
            {article.blocks ? (
              <BlogBlocks blocks={article.blocks} />
            ) : (
              /* مقال قديم بنصّ واحد — يُقرأ بنيته من شكل السطر بلا HTML. */
              <PlainProse className="br-legacy" source={article.content} />
            )}
            <ShareBar title={article.title} />
            {author?.fullName ? (
              <section className="br-author" aria-label="عن الكاتب">
                <Avatar name={author.fullName} src={author.avatarUrl ?? undefined} size="xl" viewable caption="كاتب المقال" />
                <div>
                  <small>{authorTitle(author.role)}</small>
                  <h2>{author.fullName}</h2>
                  {author.bio ? <p>{author.bio}</p> : null}
                  {author.id ? (
                    <Link to={`/blog?author=${author.id}`}>
                      كل مقالات {author.fullName} <ArrowLeft size={14} aria-hidden />
                    </Link>
                  ) : null}
                </div>
              </section>
            ) : null}
          </div>
        </div>

        {article.related?.length ? (
          <section className="br-related" aria-labelledby="br-related-title">
            <h2 id="br-related-title">اقرأ أيضاً</h2>
            <ul className="bl-grid">
              {article.related.map((item) => (
                <li key={item.id}>
                  <PostCard post={item} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <PostComments postId={article.id} />
      </Container>
    </div>
  )
}

/** شريط تقدّم القراءة — يقيس المتن وحده لا الصفحة بتذييلها وتعليقاتها. */
function ReadingProgress({ target }: { target: RefObject<HTMLDivElement | null> }) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const el = target.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const total = rect.height - window.innerHeight * 0.6
      const done = Math.min(1, Math.max(0, -rect.top / Math.max(1, total)))
      setProgress(done)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [target])
  return (
    <div className="br-progress" aria-hidden>
      <span style={{ transform: `scaleX(${progress})` }} />
    </div>
  )
}

/** العنوان الظاهر الآن — يُبرز في الفهرس. */
function useActiveHeading(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(null)
  const key = ids.join('|')
  useEffect(() => {
    const watched = key ? key.split('|') : []
    if (!watched.length || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-80px 0px -65% 0px' },
    )
    for (const id of watched) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [key])
  return active
}

function ShareBar({ title }: { title: string }) {
  const [copied, setCopied] = useState(false)
  const url = typeof window === 'undefined' ? '' : window.location.href.split('#')[0]!
  const enc = encodeURIComponent
  const targets = [
    { label: 'X', href: `https://twitter.com/intent/tweet?text=${enc(title)}&url=${enc(url)}` },
    { label: 'واتساب', href: `https://wa.me/?text=${enc(`${title}\n${url}`)}` },
    { label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}` },
  ]
  return (
    <section className="br-share" aria-label="شارك المقال">
      <span>
        <Share2 size={16} aria-hidden /> شارك المقال
      </span>
      <div>
        {targets.map((t) => (
          <a key={t.label} href={t.href} target="_blank" rel="noopener noreferrer" aria-label={`مشاركة عبر ${t.label}`}>
            {t.label}
          </a>
        ))}
        <button
          type="button"
          onClick={() => {
            void copyText(url).then((ok) => {
              if (!ok) return
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1800)
            })
          }}
        >
          {copied ? <Check size={14} aria-hidden /> : <Link2 size={14} aria-hidden />} {copied ? 'نُسخ الرابط' : 'نسخ الرابط'}
        </button>
      </div>
    </section>
  )
}

// ───────────────────────────── التعليقات ─────────────────────────────

type PostComment = {
  id: string
  content: string
  createdAt: string
  user?: { fullName?: string | null; avatarUrl?: string | null } | null
}

const NO_COMMENTS: PostComment[] = []

/**
 * تعليقات المقال — المعتمَد وحده يُعرض (يرشّحه الخادم)، فالتعليق الجديد لا
 * يظهر فور إرساله، ولهذا تقول الرسالة ذلك صراحةً بدل أن يظنّ صاحبه أنه ضاع.
 */
function PostComments({ postId }: { postId: string }) {
  const comments = useBackendResource<PostComment[]>({
    path: `/blog/posts/${postId}/comments`,
    initial: NO_COMMENTS,
    auth: false,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل التعليقات.',
  })
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const authed = isEtraSessionAuthed()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    if (content.length < 2) {
      setNotice({ tone: 'error', text: 'اكتب تعليقاً أطول قليلاً.' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await backendPost('/blog/comments', { postId, content })
      setDraft('')
      setNotice({ tone: 'ok', text: 'وصل تعليقك — يظهر بعد مراجعته.' })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر إرسال تعليقك.') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="blog-comments" aria-labelledby="blog-comments-title">
      <h2 id="blog-comments-title">
        التعليقات{comments.status === 'success' && comments.data.length ? ` (${formatArNumber(comments.data.length)})` : ''}
      </h2>

      {comments.status === 'success' && comments.data.length ? (
        <ul className="blog-comments__list">
          {comments.data.map((comment) => (
            <li key={comment.id} className="blog-comment">
              <p className="blog-comment__author">
                <Avatar name={comment.user?.fullName ?? 'قارئ'} src={comment.user?.avatarUrl ?? undefined} size="sm" viewable />
                {comment.user?.fullName ?? 'قارئ'}
                <span> · {formatPostDate(comment.createdAt)}</span>
              </p>
              {/* نصّ القارئ كما كتبه — لا HTML يُحقن. */}
              <p className="blog-comment__body">{comment.content}</p>
            </li>
          ))}
        </ul>
      ) : comments.status === 'loading' ? (
        <p className="blog-comments__empty" role="status">
          جارٍ تحميل التعليقات…
        </p>
      ) : (
        <p className="blog-comments__empty" role="status">
          لا تعليقات بعد. كن أوّل من يكتب.
        </p>
      )}

      {authed ? (
        <form className="blog-comments__form" onSubmit={submit}>
          <label htmlFor="blog-comment-input">اكتب تعليقك</label>
          <textarea
            id="blog-comment-input"
            rows={4}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="شاركنا رأيك في المقال…"
          />
          <button type="submit" disabled={busy}>
            {busy ? 'جارٍ الإرسال…' : 'أرسل التعليق'}
          </button>
        </form>
      ) : (
        /* `POST /blog/comments` يتطلّب حساباً — يُقال ذلك قبل الكتابة لا بعد ٤٠١. */
        <p className="blog-comments__empty">
          <Link to="/login">سجّل الدخول</Link> لتكتب تعليقاً.
        </p>
      )}

      {notice ? (
        <p className={`blog-comments__notice${notice.tone === 'error' ? ' blog-comments__notice--error' : ''}`} role="status">
          {notice.text}
        </p>
      ) : null}
    </section>
  )
}
