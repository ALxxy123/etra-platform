import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pin } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { Table } from '../components/Table/Table'
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { formatRelative, type ForumCategory, type ForumThreadSummary } from '../lib/collaborationApi'
import './admin-community.css'
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

type Notice = { tone: 'ok' | 'error'; text: string } | null

type CategoryDraft = {
  name: string
  slug: string
  description: string
  order: number
  isActive: boolean
}

const EMPTY_DRAFT: CategoryDraft = {
  name: '',
  slug: '',
  description: '',
  order: 0,
  isActive: true,
}

const STATUS_LABEL: Record<ForumThreadSummary['status'], string> = {
  OPEN: 'مفتوح',
  LOCKED: 'مقفل',
  HIDDEN: 'مخفي',
}

const STATUS_TONE: Record<ForumThreadSummary['status'], 'success' | 'warning' | 'gray'> = {
  OPEN: 'success',
  LOCKED: 'warning',
  HIDDEN: 'gray',
}

/** الخادم يشترط `^[a-z0-9-]+$`؛ نصيغه هنا حتى لا يُرفض الإدخال بعد الإرسال. */
function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 100)
}

const SLUG_PATTERN = /^[a-z0-9-]+$/

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null
  return (
    <p className={notice.tone === 'error' ? 'adm-notice is-error' : 'adm-notice'} role="status">
      {notice.text}
    </p>
  )
}

export function AdminCommunity() {
  const [tab, setTab] = useState<'categories' | 'threads'>('categories')
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)

  const [categories, setCategories] = useState<ForumCategory[]>([])
  const [catError, setCatError] = useState('')
  const [catLoading, setCatLoading] = useState(true)

  const loadCategories = useCallback(async () => {
    setCatLoading(true)
    try {
      setCategories(await backendGet<ForumCategory[]>('/community/categories'))
      setCatError('')
    } catch (error) {
      setCatError(backendErrorMessage(error, 'تعذّر تحميل الفئات'))
    } finally {
      setCatLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadCategories()
  }, [loadCategories])

  async function run(action: () => Promise<unknown>, ok: string, after?: () => void) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      await loadCategories()
      after?.()
      setNotice({ tone: 'ok', text: ok })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر تنفيذ الإجراء') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      {/*
       * العنوان كان «المجتمع» والقائمة الجانبية «المجتمع والإشراف» — اختلافٌ
       * كافٍ ليظنّ الداخل أنه في غير الشاشة المقصودة. وُحِّدا.
       */}
      <PageHeader
        title="المجتمع والإشراف"
        subtitle="مساحة نقاش لكل معسكر يدخلها مشتركوه ومرشده، والإشراف على ما يُنشر فيها."
      />

      <div className="adm-tabs">
        <button
          type="button"
          className={tab === 'categories' ? 'is-active' : ''}
          onClick={() => setTab('categories')}
        >
          المساحات ({formatArNumber(categories.length)})
        </button>
        <button
          type="button"
          className={tab === 'threads' ? 'is-active' : ''}
          onClick={() => setTab('threads')}
        >
          الإشراف على المواضيع
        </button>
      </div>

      <NoticeLine notice={notice} />

      {tab === 'categories' ? (
        <CategoriesTab
          categories={categories}
          loading={catLoading}
          error={catError}
          busy={busy}
          run={run}
        />
      ) : (
        <ThreadsTab categories={categories} busy={busy} setBusy={setBusy} setNotice={setNotice} />
      )}
    </Container>
  )
}

// ===========================================================================
// الفئات
// ===========================================================================

function CategoriesTab({
  categories,
  loading,
  error,
  busy,
  run,
}: {
  categories: ForumCategory[]
  loading: boolean
  error: string
  busy: boolean
  run: (action: () => Promise<unknown>, ok: string, after?: () => void) => Promise<void>
}) {
  const [draft, setDraft] = useState<CategoryDraft>(EMPTY_DRAFT)
  const [editingId, setEditingId] = useState<string | null>(null)
  /** يتتبّع ما إذا حرّر المستخدم الـslug يدوياً، فلا نطمس تعديله باشتقاق جديد. */
  const [slugTouched, setSlugTouched] = useState(false)

  const slugValid = draft.slug === '' || SLUG_PATTERN.test(draft.slug)
  const slugTaken = categories.some(
    (c) => c.slug === draft.slug && c.id !== editingId,
  )

  function reset() {
    setDraft(EMPTY_DRAFT)
    setEditingId(null)
    setSlugTouched(false)
  }

  function edit(category: ForumCategory) {
    setEditingId(category.id)
    setSlugTouched(true)
    setDraft({
      name: category.name,
      slug: category.slug,
      description: category.description ?? '',
      order: category.order,
      isActive: category.isActive,
    })
  }

  function submit() {
    const name = draft.name.trim()
    const slug = draft.slug.trim()
    if (name.length < 2) return
    if (!SLUG_PATTERN.test(slug)) return

    const payload = {
      name,
      slug,
      order: draft.order,
      isActive: draft.isActive,
      ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    }

    void run(
      () =>
        editingId
          ? backendPatch(`/community/categories/${editingId}`, payload)
          : backendPost('/community/categories', payload),
      editingId ? 'حُدّثت الفئة.' : 'أُضيفت الفئة.',
      reset,
    )
  }

  function toggleActive(category: ForumCategory) {
    void run(
      () =>
        backendPatch(`/community/categories/${category.id}`, {
          isActive: !category.isActive,
        }),
      category.isActive ? 'أُوقفت الفئة عن استقبال مواضيع جديدة.' : 'فُعّلت الفئة.',
    )
  }

  function move(category: ForumCategory, delta: number) {
    const current = category.order
    void run(
      () =>
        backendPatch(`/community/categories/${category.id}`, {
          order: Math.max(0, current + delta),
        }),
      'حُدّث الترتيب.',
    )
  }

  async function remove(category: ForumCategory) {
    /*
     * التحذير يفرّق بين الحالتين لأن أثرهما مختلف تماماً: حذف مساحة معسكر
     * يقطع مشتركين دافعين عن نقاشهم، وحذف فئة قديمة لا يمسّ أحداً.
     */
    const message = category.courseId
      ? `حذف مساحة معسكر «${category.name}»؟\n\n` +
        'هذه مساحة مشتركي المعسكر — حذفها يقطعهم عن نقاشهم، وهم دفعوا ثمنه. ' +
        'المواضيع تبقى محفوظة، لكن لا أحد يصل إليها.\n\n' +
        'لإيقاف المواضيع الجديدة مؤقتاً استخدم «تعطيل» بدل الحذف.'
      : `حذف الفئة «${category.name}»؟\n\n` +
        'فئة قديمة بلا معسكر — لا يراها أي طالب أو مرشد أصلاً. ' +
        'المواضيع المنشورة فيها تبقى ولا تُحذف.'
    if (!(await confirmDialog(message))) return
    void run(
      () => backendDelete(`/community/categories/${category.id}`),
      'حُذفت الفئة.',
      () => {
        if (editingId === category.id) reset()
      },
    )
  }

  const canSubmit =
    draft.name.trim().length >= 2 && SLUG_PATTERN.test(draft.slug) && !slugTaken && !busy

  return (
    <div className="adm-community-layout">
      {/*
       * ⛔ لا نموذج «فئة جديدة» هنا عمداً.
       *
       * كان في هذا الموضع نموذج إنشاء فئة حرّة، وما ينشئه يذهب بـ`courseId
       * = null` — و`canAccessSpace` في الخادم ترفض كل مساحة بلا معسكر لغير
       * الأدمن. فكانت كل «فئة» يضيفها المشرف **لا يراها أي طالب أو مرشد
       * إطلاقاً**، بينما تَعِده الشاشة بعكس ذلك. وعدٌ بلا تنفيذ أُزيل.
       *
       * المساحات تُشتقّ من المعسكرات وحدها: واحدة لكل معسكر، اسمها عنوانه،
       * تُنشأ تلقائياً. ويبقى التعديل والترتيب والتعطيل متاحاً على القائم.
       */}
      {editingId ? (
        <Card>
          <h3 className="adm-card-title">
            تعديل المساحة
            <button type="button" className="adm-link-btn" onClick={reset}>
              إلغاء
            </button>
          </h3>

          <InputField
            label="الاسم"
            value={draft.name}
            onChange={(e) => {
              const name = e.target.value
              setDraft((d) => ({
                ...d,
                name,
                slug: slugTouched ? d.slug : toSlug(name),
              }))
            }}
          />

          <InputField
            label="المعرّف في الرابط (slug)"
            value={draft.slug}
            hint="أحرف إنجليزية صغيرة وأرقام وشرطات فقط — يظهر في رابط المساحة."
            error={
              !slugValid
                ? 'صيغة غير صالحة: أحرف إنجليزية صغيرة وأرقام وشرطات فقط.'
                : slugTaken
                  ? 'هذا المعرّف مستخدم في مساحة أخرى.'
                  : undefined
            }
            onChange={(e) => {
              setSlugTouched(true)
              setDraft((d) => ({ ...d, slug: e.target.value.trim() }))
            }}
          />

          <TextAreaField
            label="الوصف (اختياري)"
            id="cat-desc"
            rows={3}
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
          />

          <div className="adm-form-row">
            <InputField
              label="الترتيب"
              type="number"
              min={0}
              value={draft.order}
              hint="الأصغر يظهر أولاً."
              onChange={(e) =>
                setDraft((d) => ({ ...d, order: Math.max(0, Number(e.target.value) || 0) }))
              }
            />
            <label className="adm-checkbox">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft((d) => ({ ...d, isActive: e.target.checked }))}
              />
              تستقبل مواضيع جديدة
            </label>
          </div>

          <Button variant="primary" onClick={submit} disabled={!canSubmit}>
            {busy ? 'جارٍ الحفظ...' : 'حفظ التعديل'}
          </Button>
        </Card>
      ) : null}

      <Card>
        <h3 className="adm-card-title">مساحات المعسكرات</h3>
        <p className="adm-muted">
          لكل معسكر مساحة واحدة تُنشأ تلقائياً باسمه، يدخلها مشتركوه ومرشده
          والإدارة. لا تُضاف المساحات يدوياً — تتبع المعسكرات.
        </p>
        {categories.length ? (
          <Table
            rowKey={(row) => row.id}
            columns={[
              {
                key: 'name',
                header: 'المساحة',
                render: (row) => (
                  <div>
                    <strong>{row.name}</strong>{' '}
                    {/*
                     * الشارة تكشف ما كان الجدول يخفيه: هذا الصفّ مساحة معسكر
                     * مباع لا فئة منتدى. بدونها كان `slug` المشتقّ من المعرّف
                     * (`bootcamp-9f3a…`) يبدو للمشرف اسماً عشوائياً، فلا يدرك
                     * أن «تعطيل» يُغلق مساحة مشتركين دافعين.
                     */}
                    {row.courseId ? (
                      <Badge tone="info">مساحة معسكر</Badge>
                    ) : (
                      <Badge tone="gray">فئة قديمة — لا يراها أحد</Badge>
                    )}
                    <code className="adm-slug">{row.slug}</code>
                    {row.description ? (
                      <p className="adm-muted">{row.description}</p>
                    ) : null}
                  </div>
                ),
              },
              {
                key: 'state',
                header: 'الحالة',
                render: (row) => (
                  <Badge tone={row.isActive ? 'success' : 'gray'}>
                    {row.isActive ? 'نشطة' : 'معطّلة'}
                  </Badge>
                ),
              },
              {
                key: 'order',
                header: 'الترتيب',
                render: (row) => (
                  <div className="adm-order">
                    <button
                      type="button"
                      onClick={() => move(row, -1)}
                      disabled={busy}
                      aria-label={`تقديم ${row.name}`}
                    >
                      ↑
                    </button>
                    <span>
                      {formatArNumber(row.order)}
                    </span>
                    <button
                      type="button"
                      onClick={() => move(row, 1)}
                      disabled={busy}
                      aria-label={`تأخير ${row.name}`}
                    >
                      ↓
                    </button>
                  </div>
                ),
              },
              {
                key: 'actions',
                header: '',
                render: (row) => (
                  <div className="adm-actions">
                    <Button size="sm" variant="ghost" onClick={() => edit(row)} disabled={busy}>
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => toggleActive(row)}
                      disabled={busy}
                    >
                      {row.isActive ? 'تعطيل' : 'تفعيل'}
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => remove(row)} disabled={busy}>
                      حذف
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={categories}
          />
        ) : (
          <p className="adm-muted" style={{ fontWeight: 700 }}>
            {/*
             * النصّ السابق («تُضاف فئة واحدة على الأقل») كان يخالف السلوك:
             * الفئة المُضافة يدوياً لا يراها طالب أبداً. الفراغ هنا سببه
             * الوحيد أنه لا معسكر بعد.
             */}
            {loading
              ? 'جارٍ التحميل...'
              : error ||
                'لا توجد مساحات بعد — تُنشأ تلقائياً مع أوّل معسكر. أنشئ معسكراً من «إدارة المعسكرات».'}
          </p>
        )}
      </Card>
    </div>
  )
}

// ===========================================================================
// الإشراف على المواضيع
// ===========================================================================

function ThreadsTab({
  categories,
  busy,
  setBusy,
  setNotice,
}: {
  categories: ForumCategory[]
  busy: boolean
  setBusy: (value: boolean) => void
  setNotice: (value: Notice) => void
}) {
  const [categoryId, setCategoryId] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [threads, setThreads] = useState<ForumThreadSummary[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const path = useMemo(() => {
    const params = new URLSearchParams({ pageSize: '50' })
    if (categoryId) params.set('categoryId', categoryId)
    if (query) params.set('search', query)
    return `/community/threads?${params.toString()}`
  }, [categoryId, query])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const page = await backendGet<{ items: ForumThreadSummary[]; total: number }>(path)
      setThreads(page.items)
      setTotal(page.total)
      setError('')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحميل المواضيع'))
    } finally {
      setLoading(false)
    }
  }, [path])

  useEffect(() => {
    void load()
  }, [load])

  async function moderate(id: string, body: unknown, ok: string) {
    setBusy(true)
    setNotice(null)
    try {
      await backendPatch(`/community/threads/${id}/moderate`, body)
      await load()
      setNotice({ tone: 'ok', text: ok })
    } catch (err) {
      setNotice({ tone: 'error', text: backendErrorMessage(err, 'تعذّر تنفيذ الإجراء') })
    } finally {
      setBusy(false)
    }
  }

  async function remove(thread: ForumThreadSummary) {
    if (!(await confirmDialog(`حذف الموضوع «${thread.title}» نهائياً من القائمة؟`))) return
    setBusy(true)
    setNotice(null)
    try {
      await backendDelete(`/community/threads/${thread.id}`)
      await load()
      setNotice({ tone: 'ok', text: 'حُذف الموضوع.' })
    } catch (err) {
      setNotice({ tone: 'error', text: backendErrorMessage(err, 'تعذّر الحذف') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <div className="adm-filters">
        <SelectField
          label="الفئة"
          id="mod-category"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">كل الفئات</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <form
          className="adm-search"
          onSubmit={(e) => {
            e.preventDefault()
            setQuery(search.trim())
          }}
        >
          <InputField
            label="بحث"
            value={search}
            placeholder="ابحث في العناوين والنصوص"
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button variant="secondary" type="submit">
            بحث
          </Button>
        </form>
      </div>

      <p className="adm-muted">
        {formatArNumber(total)} موضوعاً — بما فيها المخفيّة (لا يراها غير المشرف).
      </p>

      {threads.length ? (
        <Table
          rowKey={(row) => row.id}
          columns={[
            {
              key: 'thread',
              header: 'الموضوع',
              render: (row) => (
                <div>
                  <strong>
                    {row.isPinned ? <Pin size={14} strokeWidth={1.8} aria-hidden /> : null}
                    {row.title}
                  </strong>
                  <p className="adm-muted">
                    {row.author.fullName} · {row.category.name} ·{' '}
                    {formatRelative(row.lastReplyAt ?? row.createdAt)} ·{' '}
                    {formatArNumber(row.replyCount)} ردّ
                  </p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'الحالة',
              render: (row) => (
                <Badge tone={STATUS_TONE[row.status]}>{STATUS_LABEL[row.status]}</Badge>
              ),
            },
            {
              key: 'move',
              header: 'نقل',
              render: (row) => (
                <select
                  className="etra-select adm-move"
                  value={row.category.id}
                  disabled={busy}
                  onChange={(e) =>
                    void moderate(row.id, { categoryId: e.target.value }, 'نُقل الموضوع.')
                  }
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ),
            },
            {
              key: 'actions',
              header: '',
              render: (row) => (
                <div className="adm-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void moderate(
                        row.id,
                        { isPinned: !row.isPinned },
                        row.isPinned ? 'أُلغي التثبيت.' : 'ثُبّت الموضوع.',
                      )
                    }
                  >
                    {row.isPinned ? 'إلغاء التثبيت' : 'تثبيت'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void moderate(
                        row.id,
                        { status: row.status === 'LOCKED' ? 'OPEN' : 'LOCKED' },
                        row.status === 'LOCKED' ? 'فُتح الموضوع للردود.' : 'أُقفل الموضوع.',
                      )
                    }
                  >
                    {row.status === 'LOCKED' ? 'فتح' : 'إقفال'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void moderate(
                        row.id,
                        { status: row.status === 'HIDDEN' ? 'OPEN' : 'HIDDEN' },
                        row.status === 'HIDDEN' ? 'أُظهر الموضوع.' : 'أُخفي الموضوع.',
                      )
                    }
                  >
                    {row.status === 'HIDDEN' ? 'إظهار' : 'إخفاء'}
                  </Button>
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => remove(row)}>
                    حذف
                  </Button>
                </div>
              ),
            },
          ]}
          rows={threads}
        />
      ) : (
        <p className="adm-muted" style={{ fontWeight: 700 }}>
          {loading ? 'جارٍ التحميل...' : error || 'لا توجد مواضيع مطابقة.'}
        </p>
      )}
    </Card>
  )
}
