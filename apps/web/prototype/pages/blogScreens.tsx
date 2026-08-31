import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Container } from '../components/Container/Container'
import { PlainProse } from '../components/PlainProse/PlainProse'
import {
  backendErrorMessage,
  backendPost,
} from '../lib/backendClient'
import {
  EMPTY_BLOG_PAGE,
  formatPostDate,
  postCover,
  postSummary,
  readingMinutes,
  type ApiBlogPost,
  type BlogCategory,
  type BlogPage,
} from '../lib/blogData'
import { isEtraSessionAuthed } from '../lib/cartStorage'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './blog-page.css'

/**
 * المدوّنة العامة — **من الخادم لا من بيانات ثابتة**.
 *
 * ## العطل
 *
 * كانت الصفحتان تقرآن `BLOG_POSTS` من `fixtures/`: مقالات تجريبية مكتوبة في
 * الشيفرة. فالأدمن يكتب مقالاً من `/admin/blog` وينشره **ولا يراه زائر
 * واحد** — يرى مقالات لم تُكتب له. وهو عطل من صنف غلاف المعسكر نفسه: عمل
 * يُحفظ بنجاح ثم تُلغيه الواجهة بصمت.
 *
 * ## ما لا يعرفه الخادم لا يُعرض
 *
 * البيانات الثابتة كانت أغنى (كتل محتوى مبنيّة، عنوان SEO ووصفه، سمة تمييز،
 * نبذة كاتب). فما يُشتقّ بصدق يُشتقّ — وقت القراءة من عدد الكلمات، والمقال
 * المميَّز هو الأحدث — وما لا يُعرف يُترك بلا اختلاق.
 */

const BLOG_PAGE_SIZE = 9
const NO_CATEGORIES: BlogCategory[] = []

function setMetaDescription(content: string) {
  let tag = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (!tag) {
    tag = document.createElement('meta')
    tag.name = 'description'
    document.head.appendChild(tag)
  }
  tag.content = content
}

function useBlogListingSeo() {
  useEffect(() => {
    const prev = document.title
    document.title = 'مدونة إترا | مقالات برمجية وتصميم وتقنية'
    setMetaDescription(
      'تصفّح مقالات إترا: برمجة، تصميم، وتقنية — مع بحث وتصنيف وترقيم صفحات. محتوى عربي واضح لربط التعلّم بسوق العمل.',
    )
    return () => {
      document.title = prev
    }
  }, [])
}

/**
 * وصف الصفحة من الملخّص الحقيقي لا من حقل SEO مستقلّ.
 *
 * المخطط لا يحمل `seoDescription`، وإضافته حقلاً يكتبه الأدمن تعني حقلاً
 * يُنسى فيتقادم. والملخّص هو ما كُتب للقارئ أصلاً.
 */
function useArticleSeo(post: ApiBlogPost | null) {
  useEffect(() => {
    if (!post) return
    const prev = document.title
    document.title = `${post.title} | مدونة إترا`
    setMetaDescription(postSummary(post, 160))
    return () => {
      document.title = prev
    }
  }, [post])
}

export function BlogListPage() {
  useBlogListingSeo()
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [page, setPage] = useState(1)

  const categories = useBackendResource<BlogCategory[]>({
    path: '/blog/categories',
    initial: NO_CATEGORIES,
    auth: false,
    isEmpty: (rows) => rows.length === 0,
    // التصنيفات زينة تصفية: فشلها يُخفي الرقائق ولا يُقلق القارئ بشريط خطأ.
    errorMessage: '',
  })

  /*
   * التصفية والترقيم على الخادم.
   *
   * القائمة مُرقَّمة صفحاتٍ، فبحثٌ في المتصفّح يفحص **الصفحة المعروضة وحدها**
   * — يكتب القارئ كلمةً في مقال بالصفحة الثالثة فيُقال له «لا نتائج»، وهو
   * أسوأ من غياب البحث لأنه ينفي وجود ما هو موجود.
   */
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(BLOG_PAGE_SIZE),
  })
  if (categoryId) query.set('categoryId', categoryId)
  if (search) query.set('search', search)

  const posts = useBackendResource<BlogPage>({
    path: `/blog/posts?${query.toString()}`,
    initial: EMPTY_BLOG_PAGE,
    auth: false,
    isEmpty: (data) => data.items.length === 0,
    errorMessage: 'تعذّر تحميل المقالات. حاول مجدداً.',
  })

  const items = posts.data.items
  // المميَّز هو الأحدث في الصفحة الأولى بلا تصفية — لا سمة تُخزَّن في المخطط.
  const featured = page === 1 && !search && !categoryId ? items[0] : undefined
  const gridItems = featured ? items.slice(1) : items
  const totalPages = Math.max(1, posts.data.totalPages || 1)

  function submitSearch(event: FormEvent) {
    event.preventDefault()
    setSearch(searchDraft.trim())
    setPage(1)
  }

  function pickCategory(next: string | null) {
    setCategoryId(next)
    setPage(1)
  }

  return (
    <div className="blog-page">
      <header className="blog-page__hero">
        <Container>
          <div className="blog-page__hero-inner">
            <p className="blog-page__badge">مدونة إترا</p>
            <h1 className="blog-page__title">مقالات برمجية وتصميم وتقنية</h1>
            <p className="blog-page__lead">
              محتوى عربي واضح يربط التعلّم بسوق العمل — ابحث، وصفِّ حسب
              التصنيف، وتنقّل بين الصفحات.
            </p>
          </div>
        </Container>
      </header>

      <div className="blog-page__main">
        <Container>
          {featured ? (
            <article
              className="blog-featured"
              aria-labelledby="blog-featured-title"
            >
              <div className="blog-featured__media">
                <img
                  src={postCover(featured)}
                  alt=""
                  loading="eager"
                  width={1200}
                  height={675}
                />
              </div>
              <div className="blog-featured__body">
                {featured.category?.name ? (
                  <Badge tone="brand">{featured.category.name}</Badge>
                ) : null}
                <h2 id="blog-featured-title" className="blog-featured__title">
                  {featured.title}
                </h2>
                <p className="blog-featured__excerpt">{postSummary(featured)}</p>
                <Link
                  to={`/blog/${featured.slug}`}
                  className="landing-cta-pill blog-featured__cta"
                >
                  اقرأ المزيد
                </Link>
              </div>
            </article>
          ) : null}

          <div className="blog-page__toolbar">
            <form
              className="blog-page__search-wrap"
              role="search"
              onSubmit={submitSearch}
            >
              <label className="visually-hidden" htmlFor="blog-search">
                ابحث في المقالات
              </label>
              <input
                id="blog-search"
                type="search"
                value={searchDraft}
                placeholder="ابحث في المقالات…"
                onChange={(event) => setSearchDraft(event.target.value)}
              />
              <button type="submit" className="blog-page__search-btn">
                بحث
              </button>
            </form>

            {/* التصنيفات الموجودة فعلاً وحدها — خيار بلا نتيجة يخذل من ضغطه. */}
            {categories.status === 'success' && categories.data.length ? (
              <div
                className="blog-page__chips"
                role="group"
                aria-label="تصنيفات"
              >
                <button
                  type="button"
                  className={`blog-page__chip${categoryId === null ? ' blog-page__chip--on' : ''}`}
                  aria-pressed={categoryId === null}
                  onClick={() => pickCategory(null)}
                >
                  الكل
                </button>
                {categories.data.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    className={`blog-page__chip${categoryId === category.id ? ' blog-page__chip--on' : ''}`}
                    aria-pressed={categoryId === category.id}
                    onClick={() => pickCategory(category.id)}
                  >
                    {category.name}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {posts.status === 'loading' ? (
            <p className="blog-page__empty" role="status" aria-live="polite">
              جارٍ تحميل المقالات…
            </p>
          ) : posts.status === 'error' ? (
            <div className="blog-page__empty" role="alert">
              <p>{posts.error}</p>
              <button type="button" onClick={posts.retry}>
                إعادة المحاولة
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="blog-page__empty" role="status">
              {search || categoryId
                ? 'لا مقال يطابق بحثك.'
                : 'لا توجد مقالات منشورة بعد.'}
            </p>
          ) : (
            <ul className="blog-page__grid" aria-label="قائمة المقالات">
              {gridItems.map((item) => (
                <li key={item.id} className="blog-page__grid-item">
                  <Link to={`/blog/${item.slug}`} className="blog-card">
                    <div className="blog-card__media">
                      <img
                        src={postCover(item)}
                        alt=""
                        loading="lazy"
                        width={800}
                        height={450}
                      />
                    </div>
                    <div className="blog-card__body">
                      {item.category?.name ? (
                        <Badge tone="info">{item.category.name}</Badge>
                      ) : null}
                      <h3 className="blog-card__title">{item.title}</h3>
                      <p className="blog-card__excerpt">{postSummary(item)}</p>
                      <p className="blog-card__meta">
                        {formatPostDate(item.publishedAt)} ·{' '}
                        {formatArNumber(readingMinutes(item.content))} دقائق
                        قراءة
                      </p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {totalPages > 1 ? (
            <nav className="blog-pagination" aria-label="ترقيم صفحات المدونة">
              <button
                type="button"
                className="blog-pagination__btn"
                disabled={page <= 1}
                onClick={() => setPage((n) => Math.max(1, n - 1))}
              >
                السابق
              </button>
              <ol className="blog-pagination__pages">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                  <li key={n}>
                    <button
                      type="button"
                      className={`blog-pagination__page${n === page ? ' blog-pagination__page--current' : ''}`}
                      onClick={() => setPage(n)}
                      aria-current={n === page ? 'page' : undefined}
                    >
                      {formatArNumber(n)}
                    </button>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="blog-pagination__btn"
                disabled={page >= totalPages}
                onClick={() => setPage((n) => Math.min(totalPages, n + 1))}
              >
                التالي
              </button>
            </nav>
          ) : null}
        </Container>
      </div>
    </div>
  )
}

export function BlogDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const post = useBackendResource<ApiBlogPost | null>({
    path: slug ? `/blog/posts/${encodeURIComponent(slug)}` : null,
    initial: null,
    auth: false,
    isEmpty: (value) => value === null,
    errorMessage: 'تعذّر تحميل المقال. حاول مجدداً.',
  })

  useArticleSeo(post.status === 'success' ? post.data : null)

  if (post.status === 'loading') {
    return (
      <Container style={{ paddingBlock: 48 }}>
        <p className="blog-page__empty" role="status" aria-live="polite">
          جارٍ تحميل المقال…
        </p>
      </Container>
    )
  }

  if (post.status !== 'success' || !post.data) {
    return (
      <Container style={{ paddingBlock: 48 }}>
        <div className="blog-page__empty" role="status">
          <h1 className="etra-h3">المقال غير متوفر</h1>
          <p>ربما تغيّر الرابط أو لم يعد المقال منشوراً.</p>
          <Link className="landing-cta-pill" to="/blog">
            العودة للمدونة
          </Link>
        </div>
      </Container>
    )
  }

  const article = post.data

  return (
    <div className="blog-page">
      <Container>
        <article className="blog-article">
          <Link className="blog-article__back" to="/blog">
            كل المقالات ←
          </Link>

          {article.category?.name ? (
            <Badge tone="brand">{article.category.name}</Badge>
          ) : null}
          <h1 className="blog-article__title">{article.title}</h1>

          <p className="blog-article__meta">
            {article.author?.fullName ? (
              <>
                <Avatar
                  name={article.author.fullName}
                  src={article.author.avatarUrl ?? undefined}
                  size="sm"
                />
                {`${article.author.fullName} · `}
              </>
            ) : null}
            {formatPostDate(article.publishedAt)} ·{' '}
            {formatArNumber(readingMinutes(article.content))} دقائق قراءة
          </p>

          <img
            className="blog-article__cover"
            src={postCover(article)}
            alt=""
            loading="eager"
            width={1600}
            height={900}
          />

          {/*
            متن المقال نصّ عادي في القاعدة. `PlainProse` يقرأ بنيته من شكل
            السطر — عناوين وقوائم وفقرات — بلا `dangerouslySetInnerHTML`:
            محتوى يصل من محرّر ويُحقن HTML يفتح ثغرة XSS مخزَّنة.
          */}
          <PlainProse className="blog-article__body" source={article.content} />
        </article>

        <PostComments postId={article.id} />
      </Container>
    </div>
  )
}

type PostComment = {
  id: string
  content: string
  createdAt: string
  user?: { fullName?: string | null; avatarUrl?: string | null } | null
}

const NO_COMMENTS: PostComment[] = []

/**
 * تعليقات المقال.
 *
 * `POST /blog/comments` و`GET /blog/posts/:id/comments` كانا بلا مستهلك —
 * ولم يكن ممكناً وصلهما أصلاً قبل ربط المدوّنة بالخادم: التعليق يحتاج معرّف
 * مقال حقيقي، ومقالات البيانات الثابتة بلا معرّفات.
 *
 * والقائمة تعرض **المعتمَد وحده** (يرشّحه الخادم)، فالتعليق الجديد لا يظهر
 * فور إرساله — ولهذا تقول الرسالة ذلك صراحةً بدل أن يظنّ صاحبه أنه ضاع.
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
  const [notice, setNotice] = useState<{
    tone: 'ok' | 'error'
    text: string
  } | null>(null)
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
      setNotice({
        tone: 'ok',
        text: 'وصل تعليقك — يظهر بعد مراجعته.',
      })
    } catch (error) {
      setNotice({
        tone: 'error',
        text: backendErrorMessage(error, 'تعذّر إرسال تعليقك.'),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="blog-comments" aria-labelledby="blog-comments-title">
      <h2 id="blog-comments-title">التعليقات</h2>

      {comments.status === 'success' && comments.data.length ? (
        <ul className="blog-comments__list">
          {comments.data.map((comment) => (
            <li key={comment.id} className="blog-comment">
              <p className="blog-comment__author">
                <Avatar
                  name={comment.user?.fullName ?? 'قارئ'}
                  src={comment.user?.avatarUrl ?? undefined}
                  size="sm"
                />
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
        /*
         * `POST /blog/comments` يتطلّب حساباً. وعرض نموذج يرتدّ بـ٤٠١ بعد
         * الكتابة يُضيع ما كُتب ويُقرأ عطلاً — فيُقال ذلك قبل الكتابة.
         */
        <p className="blog-comments__empty">
          <Link to="/login">سجّل الدخول</Link> لتكتب تعليقاً.
        </p>
      )}

      {notice ? (
        <p
          className={`blog-comments__notice${notice.tone === 'error' ? ' blog-comments__notice--error' : ''}`}
          role="status"
        >
          {notice.text}
        </p>
      ) : null}
    </section>
  )
}
