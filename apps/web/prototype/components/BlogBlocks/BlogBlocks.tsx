import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Copy, Info, Lightbulb, X } from 'lucide-react'
import type { BlogBlock } from '@etra/validators'
import { copyText } from '../../lib/clipboard'
import './BlogBlocks.css'

/**
 * يرسم كتل المقال — في الصفحة العامة ومعاينة المحرّر ومراجعة الأدمن معاً،
 * فما يراه الكاتب قبل الإرسال هو ما يراه القارئ بعد النشر.
 *
 * لا HTML من المستخدم: كل كتلة تُرسم عناصرَ React من بياناتها، والتنسيق
 * الداخلي محصور في `**غامق**` و`[نص](رابط)` تُقرأ هنا بلا `innerHTML`.
 */

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g

/** نصّ فقرة بتنسيقه الداخلي — الروابط خارجية بـ`nofollow ugc`: كاتبها ليس الموقع. */
export function InlineText({ text }: { text: string }) {
  const lines = text.split('\n')
  return (
    <>
      {lines.map((line, lineIndex) => {
        const parts: ReactNode[] = []
        let last = 0
        for (const match of line.matchAll(INLINE)) {
          const start = match.index ?? 0
          if (start > last) parts.push(line.slice(last, start))
          if (match[1]) parts.push(<strong key={start}>{match[1]}</strong>)
          else
            parts.push(
              <a key={start} href={match[3]} target="_blank" rel="noopener noreferrer nofollow ugc">
                {match[2]}
              </a>,
            )
          last = start + match[0].length
        }
        if (last < line.length) parts.push(line.slice(last))
        return (
          <Fragment key={lineIndex}>
            {lineIndex > 0 ? <br /> : null}
            {parts}
          </Fragment>
        )
      })}
    </>
  )
}

type Shot = { url: string; alt: string; caption: string }

export function headingAnchor(blockId: string): string {
  return `section-${blockId}`
}

export function BlogBlocks({ blocks, className = '' }: { blocks: readonly BlogBlock[]; className?: string }) {
  // كل صور المقال بترتيبها — العارض يتنقّل بينها لا بين صور الكتلة وحدها.
  const shots = useMemo<Shot[]>(
    () =>
      blocks.flatMap((block) =>
        block.type === 'image' && block.url
          ? [{ url: block.url, alt: block.alt, caption: block.caption }]
          : block.type === 'gallery'
            ? block.images.filter((img) => img.url).map((img) => ({ url: img.url, alt: img.alt, caption: img.caption }))
            : [],
      ),
    [blocks],
  )
  const [open, setOpen] = useState<number | null>(null)
  const show = (url: string) => setOpen(Math.max(0, shots.findIndex((s) => s.url === url)))

  return (
    <div className={`blog-blocks ${className}`.trim()}>
      {blocks.map((block) => (
        <Block key={block.id} block={block} onZoom={show} />
      ))}
      {open !== null && shots[open] ? (
        <Lightbox shots={shots} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      ) : null}
    </div>
  )
}

function Block({ block, onZoom }: { block: BlogBlock; onZoom: (url: string) => void }) {
  switch (block.type) {
    case 'paragraph':
      return block.text.trim() ? (
        <p className="bb-p">
          <InlineText text={block.text} />
        </p>
      ) : null
    case 'heading': {
      if (!block.text.trim()) return null
      const Tag = block.level === 2 ? 'h2' : 'h3'
      return (
        <Tag id={headingAnchor(block.id)} className={`bb-h bb-h--${block.level}`}>
          {block.text}
        </Tag>
      )
    }
    case 'image':
      return block.url ? (
        <figure className={`bb-figure bb-figure--${block.size}`}>
          <button type="button" className="bb-zoom" onClick={() => onZoom(block.url)} aria-label={`تكبير الصورة: ${block.alt || 'صورة'}`}>
            <img src={block.url} alt={block.alt} loading="lazy" decoding="async" />
          </button>
          {block.caption ? <figcaption>{block.caption}</figcaption> : null}
        </figure>
      ) : null
    case 'gallery': {
      const images = block.images.filter((img) => img.url)
      if (!images.length) return null
      return (
        <figure className={`bb-gallery bb-gallery--${Math.min(images.length, 3)}`}>
          <div className="bb-gallery__grid">
            {images.map((img) => (
              <button key={img.url} type="button" className="bb-zoom" onClick={() => onZoom(img.url)} aria-label={`تكبير الصورة: ${img.alt || 'صورة'}`}>
                <img src={img.url} alt={img.alt} loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
          {block.caption ? <figcaption>{block.caption}</figcaption> : null}
        </figure>
      )
    }
    case 'quote':
      return block.text.trim() ? (
        <blockquote className="bb-quote">
          <p>{block.text}</p>
          {block.cite ? <cite>— {block.cite}</cite> : null}
        </blockquote>
      ) : null
    case 'list': {
      const items = block.items.filter((item) => item.trim())
      if (!items.length) return null
      const List = block.style === 'number' ? 'ol' : 'ul'
      return (
        <List className="bb-list">
          {items.map((item, index) => (
            <li key={index}>
              <InlineText text={item} />
            </li>
          ))}
        </List>
      )
    }
    case 'callout': {
      if (!block.text.trim()) return null
      const Icon = block.tone === 'warning' ? AlertTriangle : block.tone === 'tip' ? Lightbulb : Info
      return (
        <aside className={`bb-callout bb-callout--${block.tone}`} role="note">
          <Icon size={20} aria-hidden />
          <div>
            {block.title ? <strong>{block.title}</strong> : null}
            <p>
              <InlineText text={block.text} />
            </p>
          </div>
        </aside>
      )
    }
    case 'code':
      return block.code.trim() ? <CodeBlock language={block.language} code={block.code} /> : null
    case 'divider':
      return <hr className="bb-divider" />
  }
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="bb-code">
      <div className="bb-code__bar">
        <span>{language || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            void copyText(code).then(() => {
              setCopied(true)
              window.setTimeout(() => setCopied(false), 1600)
            })
          }}
        >
          {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {copied ? 'نُسخ' : 'نسخ'}
        </button>
      </div>
      <pre dir="ltr">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function Lightbox({
  shots,
  index,
  onIndex,
  onClose,
}: {
  shots: Shot[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}) {
  const shot = shots[index]!
  const many = shots.length > 1
  // في RTL «التالي» يساراً: السهم الأيسر يتقدّم.
  const step = useCallback((delta: number) => onIndex((index + delta + shots.length) % shots.length), [index, onIndex, shots.length])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft') step(1)
      if (event.key === 'ArrowRight') step(-1)
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose, step])

  return (
    <div className="bb-lightbox" role="dialog" aria-modal="true" aria-label="عارض الصور" onClick={onClose}>
      <button type="button" className="bb-lightbox__close" onClick={onClose} aria-label="إغلاق" autoFocus>
        <X size={22} aria-hidden />
      </button>
      {many ? (
        <>
          <button type="button" className="bb-lightbox__nav bb-lightbox__nav--prev" onClick={(e) => { e.stopPropagation(); step(-1) }} aria-label="الصورة السابقة">
            <ChevronRight size={26} aria-hidden />
          </button>
          <button type="button" className="bb-lightbox__nav bb-lightbox__nav--next" onClick={(e) => { e.stopPropagation(); step(1) }} aria-label="الصورة التالية">
            <ChevronLeft size={26} aria-hidden />
          </button>
        </>
      ) : null}
      <figure onClick={(e) => e.stopPropagation()}>
        <img src={shot.url} alt={shot.alt} />
        {shot.caption || many ? (
          <figcaption>
            {shot.caption}
            {many ? <span>{(index + 1).toLocaleString('ar-SA')} / {shots.length.toLocaleString('ar-SA')}</span> : null}
          </figcaption>
        ) : null}
      </figure>
    </div>
  )
}
