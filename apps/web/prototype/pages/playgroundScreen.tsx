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

/**
 * مستند الصندوق الرملي: صفحة ثابتة على نفس الأصل تُحمَّل في `iframe` معزول.
 *
 * كان الصندوق يُبنى بـ`srcdoc`، ومستند `srcdoc` **يرث CSP الصفحة الأم** — أي
 * أنه كان يتطلّب `script-src 'unsafe-inline'` (و`'unsafe-eval'` لـ`new
 * Function`) في سياسة الموقع كلّه. الصفحة المستقلّة تُقدَّم بسياستها الخاصة
 * وحدها، فبقيت الميزة تعمل وخرج التساهل من سياسة بقيّة الصفحات.
 */
const SANDBOX_URL = '/sandbox/playground.html'

type RunMessage = { type: 'etra:run'; token: string; source: string }

/** رمز ربط الطلب بجوابه — ليس رمز أمان، فالحماية من العزل لا من الرمز. */
function runToken(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)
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
  const readyRef = useRef(false)
  const pendingRef = useRef<RunMessage | null>(null)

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

  const postToSandbox = useCallback((message: RunMessage) => {
    // الإطار في أصل معتم فلا يمكن توجيه الرسالة لأصل بعينه — والرسالة لا تحمل
    // شيئاً سرّياً، إنما كود الطالب نفسه المعروض أمامه.
    frameRef.current?.contentWindow?.postMessage(message, '*')
  }, [])

  // استقبال مخرجات الصندوق الرملي. نتحقّق أن المرسِل هو إطارنا نفسه (الأصل
  // معتم فلا تنفع مطابقة event.origin)، ثم نطابق الرمز لتجاهل جواب متأخّر.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const frame = frameRef.current
      if (!frame || event.source !== frame.contentWindow) return
      const payload = event.data as {
        type?: string
        token?: string
        output?: string
      }
      if (!payload) return
      if (payload.type === 'etra:sandbox-ready') {
        readyRef.current = true
        const pending = pendingRef.current
        pendingRef.current = null
        if (pending) postToSandbox(pending)
        return
      }
      if (payload.token !== tokenRef.current) return
      setOutput(payload.output ?? '')
      setRunning(false)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [postToSandbox])

  const run = useCallback(() => {
    if (!RUNNABLE.has(language)) return
    if (!frameRef.current) return
    setRunning(true)
    setOutput('')
    const token = runToken()
    tokenRef.current = token
    const message: RunMessage = { type: 'etra:run', token, source }
    // ضغطة مبكّرة قبل تحميل الإطار: تُحفظ وتُرسل فور جاهزيته.
    if (readyRef.current) postToSandbox(message)
    else pendingRef.current = message
    // حارس: كود يعلّق في حلقة لا نهائية لا يترك الزر «يعمل» إلى الأبد
    window.setTimeout(() => setRunning(false), 5_000)
  }, [language, source, postToSandbox])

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
        src={SANDBOX_URL}
        sandbox="allow-scripts"
        style={{ display: 'none' }}
      />
    </section>
  )
}
