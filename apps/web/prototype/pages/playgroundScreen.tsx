import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { backendErrorMessage, backendPut } from '../lib/backendClient'
import { useLoadable, type CodeSnippet } from '../lib/collaborationApi'
import './student-dashboard.css'
import './collaboration.css'

/**
 * اللغات التي ينفّذها المتصفح اليوم مقابل التي تُحفظ فقط.
 *
 * JavaScript يُنفَّذ داخل `iframe` بصندوق رملي بلا `allow-same-origin`، فالكود
 * يعمل في أصلٍ معتم لا يصل إلى كوكيز الجلسة ولا إلى DOM الصفحة. أي تشغيل على
 * الخادم مرفوض من الأساس (انظر `playground.service.ts`).
 */
const RUNNABLE = new Set(['javascript'])

const LANGUAGE_LABEL: Record<string, string> = {
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  html: 'HTML',
  sql: 'SQL',
}

const STARTER: Record<string, string> = {
  javascript: 'const items = [1, 2, 3]\nfor (const item of items) {\n  console.log(item)\n}',
  python: 'items = [1, 2, 3]\nfor item in items:\n    print(item)',
  typescript: 'const greet = (name: string): string => `hello ${name}`\nconsole.log(greet("ETRA"))',
  html: '<h1>مرحباً بك</h1>',
  sql: 'SELECT title, price FROM courses WHERE is_free = false;',
}

const CLOSING_SCRIPT_TAG = `</${'script'}>`

/**
 * مستند الصندوق الرملي: يلتقط `console` ويعيد المخرجات للنافذة الأم.
 *
 * كود المستخدم يُمرَّر كنصّ إلى `new Function` بدل حقنه داخل وسم `script`:
 * الحقن النصّي يسمح لكود يحوي وسم إغلاق بالخروج منه وكتابة HTML في المستند.
 * الأثر محصور داخل الإطار على أي حال، لكن لا داعي لثغرة مجانية.
 */
function sandboxDocument(source: string, token: string): string {
  return [
    '<!doctype html><meta charset="utf-8"><script>',
    '(function () {',
    '  var out = [];',
    '  function say() {',
    '    out.push(Array.prototype.map.call(arguments, function (a) {',
    '      try { return typeof a === "object" ? JSON.stringify(a) : String(a); }',
    '      catch (e) { return String(a); }',
    '    }).join(" "));',
    '  }',
    '  console.log = say; console.error = say; console.warn = say; console.info = say;',
    '  try {',
    `    new Function(${JSON.stringify(source)})();`,
    '  } catch (e) {',
    '    out.push(String(e && e.message ? e.message : e));',
    '  }',
    `  parent.postMessage({ token: ${JSON.stringify(token)}, output: out.join("\\n") }, "*");`,
    '})();',
    CLOSING_SCRIPT_TAG,
  ].join('\n')
}

export function StudentCodePlayground() {
  const [params] = useSearchParams()
  const lessonId = params.get('lessonId') ?? undefined
  const [language, setLanguage] = useState('javascript')
  const [source, setSource] = useState('')
  const [output, setOutput] = useState('')
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const tokenRef = useRef('')

  const query = new URLSearchParams({
    language,
    ...(lessonId ? { lessonId } : {}),
  }).toString()
  const saved = useLoadable<CodeSnippet | null>(`/playground/snippet?${query}`, null)

  // تحميل المحاولة المحفوظة، أو قالب البداية إن لم توجد
  useEffect(() => {
    if (saved.loading) return
    setSource(saved.data?.source ?? STARTER[language] ?? '')
    setOutput(saved.data?.lastOutput ?? '')
  }, [saved.data, saved.loading, language])

  // استقبال مخرجات الصندوق الرملي — نطابق الرمز لنتجاهل أي رسالة غريبة
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const payload = event.data as { token?: string; output?: string }
      if (!payload || payload.token !== tokenRef.current) return
      setOutput(payload.output ?? '')
      setRunning(false)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const run = useCallback(() => {
    if (!RUNNABLE.has(language)) return
    const frame = frameRef.current
    if (!frame) return
    setRunning(true)
    setOutput('')
    tokenRef.current = Math.random().toString(36).slice(2)
    frame.srcdoc = sandboxDocument(source, tokenRef.current)
    // حارس: كود يعلّق في حلقة لا نهائية لا يترك الزر «يعمل» إلى الأبد
    window.setTimeout(() => setRunning(false), 5_000)
  }, [language, source])

  async function save() {
    setSaving(true)
    setNotice('')
    try {
      await backendPut('/playground/snippet', {
        language,
        source,
        ...(lessonId ? { lessonId } : {}),
        ...(output ? { lastOutput: output.slice(0, 20_000) } : {}),
      })
      setNotice('حُفظ الكود.')
      window.setTimeout(() => setNotice(''), 2500)
    } catch (error) {
      setNotice(backendErrorMessage(error, 'تعذّر الحفظ'))
    } finally {
      setSaving(false)
    }
  }

  const runnable = RUNNABLE.has(language)

  return (
    <section className="student-page">
      <div className="student-page__header">
        <div>
          <p className="student-page__eyebrow">طبّق ما تعلّمته — الكود يُحفظ في حسابك</p>
          <h1>محرر الأكواد</h1>
        </div>
        <div className="student-page__action">
          <select
            className="collab-select"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            aria-label="لغة البرمجة"
          >
            {Object.entries(LANGUAGE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {notice ? <p className="collab-notice">{notice}</p> : null}

      <div className="collab-playground">
        <article className="student-panel">
          <div className="collab-playground__head">
            <h2 className="student-panel__title">المحرر</h2>
            {runnable ? (
              <Badge tone="success">قابل للتشغيل في المتصفح</Badge>
            ) : (
              <Badge tone="gray">حفظ فقط</Badge>
            )}
          </div>
          <textarea
            className="collab-code-editor"
            value={source}
            spellCheck={false}
            onChange={(e) => setSource(e.target.value)}
            rows={18}
            dir="ltr"
          />
          <div className="student-actions-row">
            <Button variant="gradient" onClick={run} disabled={!runnable || running}>
              {running ? 'جارٍ التشغيل...' : 'تشغيل الكود'}
            </Button>
            <Button variant="secondary" onClick={save} disabled={saving}>
              {saving ? 'جارٍ الحفظ...' : 'حفظ'}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setSource(STARTER[language] ?? '')}
              disabled={saving}
            >
              إعادة تعيين
            </Button>
          </div>
        </article>

        <article className="student-panel">
          <h2 className="student-panel__title">المخرجات</h2>
          <pre className="collab-console" dir="ltr">
            {output || (runnable ? 'شغّل الكود لعرض المخرجات.' : '')}
          </pre>
          {!runnable ? (
            <p className="collab-muted">
              تشغيل {LANGUAGE_LABEL[language]} داخل المتصفح غير مفعّل بعد — يُحفظ كودك
              ويمكن لمرشدك مراجعته.
            </p>
          ) : null}
        </article>
      </div>

      {/* الصندوق الرملي: بلا allow-same-origin فلا وصول لكوكيز الجلسة ولا للـDOM */}
      <iframe
        ref={frameRef}
        title="بيئة تشغيل معزولة"
        sandbox="allow-scripts"
        style={{ display: 'none' }}
      />
    </section>
  )
}
