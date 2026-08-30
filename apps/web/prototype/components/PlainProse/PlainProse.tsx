import { parsePlainProse } from '../../lib/plainProse'
import './PlainProse.css'

/**
 * يعرض نصّ الأدمن العادي ببنيته: فقرات وعناوين وقوائم.
 *
 * لا `dangerouslySetInnerHTML` ولا محرّر غنيّ: النصّ يبقى نصّاً، ونحن نقرأ
 * نيّة السطر من شكله. فما من HTML يصل من المستخدم، وما من تنقية تُنسى.
 */
export function PlainProse({
  source,
  className = '',
  fallback,
}: {
  source: string | null | undefined
  className?: string
  fallback?: string
}) {
  const blocks = parsePlainProse(source)

  if (blocks.length === 0) {
    return fallback ? (
      <div className={`plain-prose ${className}`.trim()}>
        <p>{fallback}</p>
      </div>
    ) : null
  }

  return (
    <div className={`plain-prose ${className}`.trim()}>
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          /*
           * `h3` لا `h2`: العنوان `h1` للمعسكر، وهذه عناوين داخل وصفه.
           * قفزة المستوى تكسر تصفّح القارئ الآلي بالعناوين.
           */
          return <h3 key={index}>{block.text}</h3>
        }
        if (block.kind === 'list') {
          return (
            <ul key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{item}</li>
              ))}
            </ul>
          )
        }
        return <p key={index}>{block.text}</p>
      })}
    </div>
  )
}
