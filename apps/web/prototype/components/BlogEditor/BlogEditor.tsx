import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlignRight,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  GripVertical,
  Heading2,
  Image as ImageIcon,
  Images,
  Info,
  List,
  Minus,
  PencilLine,
  Plus,
  Quote,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import {
  BLOG_MIN_WORDS,
  blogBlocksToPlainText,
  blogPublishIssues,
  blogWordCount,
  type BlogBlock,
  type BlogBlockType,
} from '@etra/validators'
import { BlogBlocks } from '../BlogBlocks/BlogBlocks'
import { ImageUploader } from '../ImageUploader/ImageUploader'
import { parsePlainProse } from '../../lib/plainProse'
import { formatArNumber } from '../../lib/formatAr'
import './BlogEditor.css'
import { confirmDialog } from '../ConfirmDialog/ConfirmDialog'

/**
 * محرّر المقال — المرشد والأدمن يكتبان به.
 *
 * المقال كتل يرتّبها الكاتب كما يريد: فقرة، عنوان، صورة بتعليق تحتها، معرض،
 * اقتباس، قائمة، ملاحظة، شيفرة، فاصل. كل كتلة تُنقل بالسحب أو بالأسهم،
 * وتُضاف كتلة بين أي اثنتين. والمعاينة ترسم بالمكوّن نفسه الذي يراه القارئ.
 *
 * المحرّر مضبوط من الصفحة (`value`/`onChange`): الحفظ والإرسال قرارها،
 * وهو يعرض فقط ما ينقص المقال ليكون جاهزاً — من `blogPublishIssues` نفسها
 * التي يفحص بها الخادم.
 */

export type BlogDraft = {
  title: string
  excerpt: string
  coverImageUrl: string
  categoryId: string | null
  blocks: BlogBlock[]
}

export const EMPTY_BLOG_DRAFT: BlogDraft = {
  title: '',
  excerpt: '',
  coverImageUrl: '',
  categoryId: null,
  blocks: [],
}

export function newBlockId(): string {
  return Math.random().toString(36).slice(2, 10)
}

/** متن قديم بنصّ واحد ← كتل، ليُكمل الكاتب منه لا من الصفر. */
export function blocksFromLegacy(content: string | null | undefined): BlogBlock[] {
  return parsePlainProse(content).map((block): BlogBlock => {
    if (block.kind === 'heading') return { id: newBlockId(), type: 'heading', level: 2, text: block.text }
    if (block.kind === 'list') return { id: newBlockId(), type: 'list', style: 'bullet', items: block.items }
    return { id: newBlockId(), type: 'paragraph', text: block.text }
  })
}

const PALETTE: Array<{ type: BlogBlockType; label: string; hint: string; icon: ReactNode }> = [
  { type: 'paragraph', label: 'فقرة', hint: 'نص المقال', icon: <AlignRight size={18} /> },
  { type: 'heading', label: 'عنوان', hint: 'يقسّم المقال ويظهر في الفهرس', icon: <Heading2 size={18} /> },
  { type: 'image', label: 'صورة', hint: 'بتعليق تحتها', icon: <ImageIcon size={18} /> },
  { type: 'gallery', label: 'معرض صور', hint: 'صورتان إلى ست', icon: <Images size={18} /> },
  { type: 'quote', label: 'اقتباس', hint: 'جملة بارزة', icon: <Quote size={18} /> },
  { type: 'list', label: 'قائمة', hint: 'نقاط أو خطوات مرقّمة', icon: <List size={18} /> },
  { type: 'callout', label: 'ملاحظة', hint: 'معلومة أو نصيحة أو تنبيه', icon: <Info size={18} /> },
  { type: 'code', label: 'شيفرة', hint: 'مقطع برمجي', icon: <Code2 size={18} /> },
  { type: 'divider', label: 'فاصل', hint: 'يفصل بين الأقسام', icon: <Minus size={18} /> },
]

const LABEL: Record<BlogBlockType, string> = Object.fromEntries(PALETTE.map((p) => [p.type, p.label])) as Record<
  BlogBlockType,
  string
>

function createBlock(type: BlogBlockType): BlogBlock {
  const id = newBlockId()
  switch (type) {
    case 'paragraph':
      return { id, type, text: '' }
    case 'heading':
      return { id, type, level: 2, text: '' }
    case 'image':
      return { id, type, url: '', alt: '', caption: '', size: 'normal' }
    case 'gallery':
      return {
        id,
        type,
        caption: '',
        images: [
          { url: '', alt: '', caption: '' },
          { url: '', alt: '', caption: '' },
        ],
      }
    case 'quote':
      return { id, type, text: '', cite: '' }
    case 'list':
      return { id, type, style: 'bullet', items: [''] }
    case 'callout':
      return { id, type, tone: 'info', title: '', text: '' }
    case 'code':
      return { id, type, language: '', code: '' }
    case 'divider':
      return { id, type }
  }
}

export function BlogEditor({
  value,
  onChange,
  categories,
  onBusyChange,
  toolbar,
  notice,
}: {
  value: BlogDraft
  onChange: (next: BlogDraft) => void
  categories: Array<{ id: string; name: string }>
  /** صورة لم يُعتمد رفعها بعد — الصفحة تمنع الحفظ حتى تنتهي. */
  onBusyChange?: (busy: boolean) => void
  /** أزرار الحفظ والإرسال — تملكها الصفحة. */
  toolbar?: ReactNode
  /** شريط فوق المحرّر: حالة المراجعة أو ملاحظة الأدمن. */
  notice?: ReactNode
}) {
  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [inserting, setInserting] = useState<number | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const busyIds = useRef(new Set<string>())

  const set = <K extends keyof BlogDraft>(key: K, v: BlogDraft[K]) => onChange({ ...value, [key]: v })
  const setBlocks = (blocks: BlogBlock[]) => onChange({ ...value, blocks })
  const patch = (id: string, next: Partial<BlogBlock>) =>
    setBlocks(value.blocks.map((b) => (b.id === id ? ({ ...b, ...next } as BlogBlock) : b)))

  const issues = useMemo(() => blogPublishIssues(value), [value])
  const issueByBlock = useMemo(() => {
    const map = new Map<string, string>()
    for (const issue of issues) if (issue.blockId && !map.has(issue.blockId)) map.set(issue.blockId, issue.message)
    return map
  }, [issues])
  const words = blogWordCount(value.blocks)
  const minutes = Math.max(1, Math.round(words / 200))

  const reportBusy = useCallback(
    (id: string, busy: boolean) => {
      if (busy) busyIds.current.add(id)
      else busyIds.current.delete(id)
      onBusyChange?.(busyIds.current.size > 0)
    },
    [onBusyChange],
  )

  function insert(type: BlogBlockType, at: number) {
    const block = createBlock(type)
    const blocks = [...value.blocks]
    blocks.splice(at, 0, block)
    setBlocks(blocks)
    setInserting(null)
    setFocusId(block.id)
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= value.blocks.length || from === to) return
    const blocks = [...value.blocks]
    const [item] = blocks.splice(from, 1)
    blocks.splice(to, 0, item!)
    setBlocks(blocks)
  }

  function duplicate(index: number) {
    const source = value.blocks[index]!
    const copy = { ...structuredClone(source), id: newBlockId() } as BlogBlock
    const blocks = [...value.blocks]
    blocks.splice(index + 1, 0, copy)
    setBlocks(blocks)
  }

  async function remove(index: number) {
    const block = value.blocks[index]!
    const hasContent =
      blogBlocksToPlainText([block]).trim() !== '' ||
      (block.type === 'image' && block.url !== '') ||
      (block.type === 'gallery' && block.images.some((img) => img.url))
    if (hasContent && !(await confirmDialog(`حذف ${LABEL[block.type]}؟`))) return
    reportBusy(block.id, false)
    setBlocks(value.blocks.filter((_, i) => i !== index))
  }

  function drop(index: number) {
    if (!dragId) return
    const from = value.blocks.findIndex((b) => b.id === dragId)
    if (from === -1) return
    move(from, from < index ? index - 1 : index)
    setDragId(null)
    setDropAt(null)
  }

  return (
    <div className="be">
      <div className="be-toolbar">
        <div className="be-modes" role="tablist" aria-label="وضع المحرّر">
          <button type="button" role="tab" aria-selected={mode === 'edit'} className={mode === 'edit' ? 'is-on' : undefined} onClick={() => setMode('edit')}>
            <PencilLine size={16} aria-hidden /> تحرير
          </button>
          <button type="button" role="tab" aria-selected={mode === 'preview'} className={mode === 'preview' ? 'is-on' : undefined} onClick={() => setMode('preview')}>
            <Eye size={16} aria-hidden /> معاينة
          </button>
        </div>
        <span className="be-stats" aria-live="polite">
          {formatArNumber(words)} كلمة · {formatArNumber(minutes)} د قراءة
        </span>
        <div className="be-toolbar__actions">{toolbar}</div>
      </div>

      {notice}

      {mode === 'preview' ? (
        <article className="be-preview" aria-label="معاينة المقال">
          {value.coverImageUrl ? <img className="be-preview__cover" src={value.coverImageUrl} alt="" /> : null}
          <h1>{value.title || 'عنوان المقال'}</h1>
          {value.excerpt ? <p className="be-preview__excerpt">{value.excerpt}</p> : null}
          {value.blocks.length ? <BlogBlocks blocks={value.blocks} /> : <p className="be-empty-note">لا محتوى بعد.</p>}
        </article>
      ) : (
        <div className="be-layout">
          <div className="be-main">
            <section className="be-cover" aria-label="صورة الغلاف">
              <ImageUploader
                label="صورة الغلاف"
                spec="blogCover"
                value={value.coverImageUrl || null}
                onChange={(url) => set('coverImageUrl', url ?? '')}
                onBusyChange={(busy) => reportBusy('__cover', busy)}
              />
            </section>
            <label className="be-title">
              <span className="visually-hidden">عنوان المقال</span>
              <textarea
                rows={1}
                maxLength={160}
                placeholder="عنوان المقال"
                aria-label="عنوان المقال"
                value={value.title}
                onChange={(e) => set('title', e.target.value.replace(/\n/g, ' '))}
              />
            </label>
            <label className="be-excerpt">
              <span>الملخّص</span>
              <textarea
                rows={2}
                maxLength={300}
                placeholder="سطران يشدّان القارئ — يظهران في بطاقة المقال وعند مشاركته."
                value={value.excerpt}
                onChange={(e) => set('excerpt', e.target.value)}
              />
              <small>{formatArNumber(value.excerpt.trim().length)} / ٣٠٠</small>
            </label>

            <ol className="be-blocks" aria-label="كتل المقال">
              {value.blocks.map((block, index) => (
                <li
                  key={block.id}
                  className={[
                    'be-block',
                    dragId === block.id ? 'is-dragging' : '',
                    dropAt === index ? 'is-drop-before' : '',
                    issueByBlock.has(block.id) ? 'has-issue' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-label={`${LABEL[block.type]} ${formatArNumber(index + 1)}`}
                  onDragOver={(e) => {
                    if (!dragId) return
                    e.preventDefault()
                    const rect = e.currentTarget.getBoundingClientRect()
                    setDropAt(e.clientY < rect.top + rect.height / 2 ? index : index + 1)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    drop(dropAt ?? index)
                  }}
                >
                  <Inserter open={inserting === index} onOpen={() => setInserting(inserting === index ? null : index)} onPick={(type) => insert(type, index)} />
                  <div className="be-block__bar">
                    <span
                      className="be-grip"
                      draggable
                      onDragStart={(e) => {
                        setDragId(block.id)
                        e.dataTransfer.effectAllowed = 'move'
                        e.dataTransfer.setData('text/plain', block.id)
                      }}
                      onDragEnd={() => {
                        setDragId(null)
                        setDropAt(null)
                      }}
                      title="اسحب لتغيير الترتيب"
                      aria-hidden
                    >
                      <GripVertical size={16} />
                    </span>
                    <span className="be-block__type">{LABEL[block.type]}</span>
                    <div className="be-block__tools">
                      <button type="button" onClick={() => move(index, index - 1)} disabled={index === 0} aria-label={`نقل ${LABEL[block.type]} ${formatArNumber(index + 1)} لأعلى`}>
                        <ArrowUp size={15} aria-hidden />
                      </button>
                      <button type="button" onClick={() => move(index, index + 1)} disabled={index === value.blocks.length - 1} aria-label={`نقل ${LABEL[block.type]} ${formatArNumber(index + 1)} لأسفل`}>
                        <ArrowDown size={15} aria-hidden />
                      </button>
                      <button type="button" onClick={() => duplicate(index)} aria-label={`تكرار ${LABEL[block.type]} ${formatArNumber(index + 1)}`}>
                        <Copy size={15} aria-hidden />
                      </button>
                      <button type="button" className="is-danger" onClick={() => remove(index)} aria-label={`حذف ${LABEL[block.type]} ${formatArNumber(index + 1)}`}>
                        <Trash2 size={15} aria-hidden />
                      </button>
                    </div>
                  </div>
                  <BlockFields
                    block={block}
                    autoFocus={focusId === block.id}
                    onChange={(next) => patch(block.id, next)}
                    onBusy={(busy) => reportBusy(block.id, busy)}
                  />
                  {issueByBlock.has(block.id) ? <p className="be-block__issue">{issueByBlock.get(block.id)}</p> : null}
                </li>
              ))}
              {dropAt === value.blocks.length ? <li className="be-drop-end" aria-hidden /> : null}
            </ol>

            <div
              className="be-palette"
              onDragOver={(e) => {
                if (dragId) {
                  e.preventDefault()
                  setDropAt(value.blocks.length)
                }
              }}
              onDrop={(e) => {
                e.preventDefault()
                drop(value.blocks.length)
              }}
            >
              <p>{value.blocks.length ? 'أضف إلى نهاية المقال' : 'ابدأ مقالك بإضافة كتلة'}</p>
              <div className="be-palette__grid">
                {PALETTE.map((item) => (
                  <button key={item.type} type="button" onClick={() => insert(item.type, value.blocks.length)}>
                    <span className="be-palette__icon" aria-hidden>{item.icon}</span>
                    <strong>{item.label}</strong>
                    <small>{item.hint}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <aside className="be-side" aria-label="إعدادات المقال">
            <section className="be-card">
              <h3>التصنيف</h3>
              <select
                className="etra-input"
                aria-label="تصنيف المقال"
                value={value.categoryId ?? ''}
                onChange={(e) => set('categoryId', e.target.value || null)}
              >
                <option value="">بلا تصنيف</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </section>
            <section className="be-card" aria-label="جاهزية المقال">
              <h3>
                {issues.length ? (
                  <>
                    <TriangleAlert size={16} aria-hidden /> قبل الإرسال
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={16} aria-hidden /> المقال جاهز
                  </>
                )}
              </h3>
              {issues.length ? (
                <ul className="be-issues">
                  {issues.slice(0, 8).map((issue, i) => (
                    <li key={i}>{issue.message}</li>
                  ))}
                  {issues.length > 8 ? <li>و{formatArNumber(issues.length - 8)} ملاحظات أخرى.</li> : null}
                </ul>
              ) : (
                <p className="be-ready">كل ما يلزم موجود. راجع المعاينة ثم أرسل.</p>
              )}
              <div className="be-meter" aria-hidden>
                <span style={{ width: `${Math.min(100, (words / BLOG_MIN_WORDS) * 100)}%` }} />
              </div>
            </section>
            <section className="be-card be-tips">
              <h3>تنسيق داخل الفقرة</h3>
              <p>
                <code>**نص غامق**</code> يظهر <strong>غامقاً</strong>.
              </p>
              <p>
                <code dir="ltr">[النص](https://…)</code> يصير رابطاً.
              </p>
              <p>سطر جديد داخل الفقرة: Enter. فقرة جديدة: أضف كتلة.</p>
            </section>
          </aside>
        </div>
      )}
    </div>
  )
}

function Inserter({ open, onOpen, onPick }: { open: boolean; onOpen: () => void; onPick: (type: BlogBlockType) => void }) {
  return (
    <div className={`be-inserter ${open ? 'is-open' : ''}`.trim()}>
      <button type="button" className="be-inserter__btn" onClick={onOpen} aria-expanded={open} aria-label="أضف كتلة هنا">
        <Plus size={14} aria-hidden />
      </button>
      {open ? (
        <div className="be-inserter__menu" role="menu">
          {PALETTE.map((item) => (
            <button key={item.type} type="button" role="menuitem" onClick={() => onPick(item.type)}>
              {item.icon} {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** حقل نص ينمو مع الكتابة — لا شريط تمرير داخل فقرة. */
function GrowingText({
  value,
  onChange,
  placeholder,
  label,
  autoFocus,
  mono,
  minRows = 2,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  label: string
  autoFocus?: boolean
  mono?: boolean
  minRows?: number
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])
  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])
  return (
    <textarea
      ref={ref}
      className={`be-text ${mono ? 'be-text--mono' : ''}`.trim()}
      rows={minRows}
      aria-label={label}
      placeholder={placeholder}
      dir={mono ? 'ltr' : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

function BlockFields({
  block,
  onChange,
  onBusy,
  autoFocus,
}: {
  block: BlogBlock
  onChange: (next: Partial<BlogBlock>) => void
  onBusy: (busy: boolean) => void
  autoFocus: boolean
}) {
  switch (block.type) {
    case 'paragraph':
      return (
        <GrowingText
          label="نص الفقرة"
          autoFocus={autoFocus}
          placeholder="اكتب فقرتك… استعمل **غامق** و[رابط](https://…) عند الحاجة."
          value={block.text}
          onChange={(text) => onChange({ text })}
          minRows={3}
        />
      )
    case 'heading':
      return (
        <div className="be-heading">
          <div className="be-seg" role="group" aria-label="مستوى العنوان">
            {([2, 3] as const).map((level) => (
              <button key={level} type="button" aria-pressed={block.level === level} className={block.level === level ? 'is-on' : undefined} onClick={() => onChange({ level })}>
                {level === 2 ? 'عنوان رئيسي' : 'عنوان فرعي'}
              </button>
            ))}
          </div>
          <input
            className={`be-heading__input be-heading__input--${block.level}`}
            aria-label="نص العنوان"
            placeholder="عنوان القسم"
            maxLength={160}
            autoFocus={autoFocus}
            value={block.text}
            onChange={(e) => onChange({ text: e.target.value })}
          />
        </div>
      )
    case 'image':
      return (
        <div className="be-image">
          <ImageUploader label="الصورة" spec="blogImage" value={block.url || null} onChange={(url) => onChange({ url: url ?? '' })} onBusyChange={onBusy} />
          <div className="be-fields">
            <input className="etra-input" aria-label="وصف الصورة" placeholder="وصف الصورة لمن لا يراها (مطلوب)" maxLength={200} value={block.alt} onChange={(e) => onChange({ alt: e.target.value })} />
            <input className="etra-input" aria-label="تعليق تحت الصورة" placeholder="تعليق يظهر تحت الصورة (اختياري)" maxLength={300} value={block.caption} onChange={(e) => onChange({ caption: e.target.value })} />
            <div className="be-seg" role="group" aria-label="عرض الصورة">
              {(
                [
                  ['normal', 'بعرض النص'],
                  ['wide', 'عريضة'],
                  ['full', 'بعرض الصفحة'],
                ] as const
              ).map(([size, text]) => (
                <button key={size} type="button" aria-pressed={block.size === size} className={block.size === size ? 'is-on' : undefined} onClick={() => onChange({ size })}>
                  {text}
                </button>
              ))}
            </div>
          </div>
        </div>
      )
    case 'gallery':
      return <GalleryFields block={block} onChange={onChange} onBusy={onBusy} />
    case 'quote':
      return (
        <div className="be-fields">
          <GrowingText label="نص الاقتباس" autoFocus={autoFocus} placeholder="الجملة التي تريدها بارزة" value={block.text} onChange={(text) => onChange({ text })} />
          <input className="etra-input" aria-label="قائل الاقتباس" placeholder="القائل أو المصدر (اختياري)" maxLength={120} value={block.cite} onChange={(e) => onChange({ cite: e.target.value })} />
        </div>
      )
    case 'list':
      return (
        <div className="be-fields">
          <div className="be-seg" role="group" aria-label="نوع القائمة">
            {(
              [
                ['bullet', 'نقاط'],
                ['number', 'خطوات مرقّمة'],
              ] as const
            ).map(([style, text]) => (
              <button key={style} type="button" aria-pressed={block.style === style} className={block.style === style ? 'is-on' : undefined} onClick={() => onChange({ style })}>
                {text}
              </button>
            ))}
          </div>
          <GrowingText
            label="عناصر القائمة"
            autoFocus={autoFocus}
            placeholder={'عنصر في كل سطر\nالعنصر الثاني'}
            value={block.items.join('\n')}
            onChange={(text) => onChange({ items: text.split('\n') })}
            minRows={3}
          />
        </div>
      )
    case 'callout':
      return (
        <div className="be-fields">
          <div className="be-seg" role="group" aria-label="نوع الملاحظة">
            {(
              [
                ['info', 'معلومة'],
                ['tip', 'نصيحة'],
                ['warning', 'تنبيه'],
              ] as const
            ).map(([tone, text]) => (
              <button key={tone} type="button" aria-pressed={block.tone === tone} className={block.tone === tone ? 'is-on' : undefined} onClick={() => onChange({ tone })}>
                {text}
              </button>
            ))}
          </div>
          <input className="etra-input" aria-label="عنوان الملاحظة" placeholder="عنوان قصير (اختياري)" maxLength={80} value={block.title} onChange={(e) => onChange({ title: e.target.value })} />
          <GrowingText label="نص الملاحظة" autoFocus={autoFocus} placeholder="نص الملاحظة" value={block.text} onChange={(text) => onChange({ text })} />
        </div>
      )
    case 'code':
      return (
        <div className="be-fields">
          <input className="etra-input" dir="ltr" aria-label="لغة الشيفرة" placeholder="language (js, python…)" maxLength={30} value={block.language} onChange={(e) => onChange({ language: e.target.value })} />
          <GrowingText label="الشيفرة" mono autoFocus={autoFocus} placeholder="// code" value={block.code} onChange={(code) => onChange({ code })} minRows={4} />
        </div>
      )
    case 'divider':
      return <hr className="be-divider" />
  }
}

function GalleryFields({
  block,
  onChange,
  onBusy,
}: {
  block: Extract<BlogBlock, { type: 'gallery' }>
  onChange: (next: Partial<BlogBlock>) => void
  onBusy: (busy: boolean) => void
}) {
  const busy = useRef(new Set<number>())
  const setImage = (index: number, next: Partial<{ url: string; alt: string; caption: string }>) =>
    onChange({ images: block.images.map((img, i) => (i === index ? { ...img, ...next } : img)) })
  return (
    <div className="be-gallery">
      <div className="be-gallery__grid">
        {block.images.map((img, index) => (
          <div key={index} className="be-gallery__item">
            <ImageUploader
              label={`صورة ${formatArNumber(index + 1)}`}
              spec="blogImage"
              value={img.url || null}
              onChange={(url) => setImage(index, { url: url ?? '' })}
              onBusyChange={(b) => {
                if (b) busy.current.add(index)
                else busy.current.delete(index)
                onBusy(busy.current.size > 0)
              }}
            />
            <input className="etra-input" aria-label={`وصف الصورة ${formatArNumber(index + 1)}`} placeholder="وصف الصورة (مطلوب)" maxLength={200} value={img.alt} onChange={(e) => setImage(index, { alt: e.target.value })} />
            {block.images.length > 2 ? (
              <button type="button" className="be-link-btn" onClick={() => onChange({ images: block.images.filter((_, i) => i !== index) })}>
                إزالة الصورة
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <div className="be-fields">
        {block.images.length < 6 ? (
          <button type="button" className="be-link-btn" onClick={() => onChange({ images: [...block.images, { url: '', alt: '', caption: '' }] })}>
            <Plus size={14} aria-hidden /> أضف صورة للمعرض
          </button>
        ) : null}
        <input className="etra-input" aria-label="تعليق المعرض" placeholder="تعليق تحت المعرض (اختياري)" maxLength={300} value={block.caption} onChange={(e) => onChange({ caption: e.target.value })} />
      </div>
    </div>
  )
}
