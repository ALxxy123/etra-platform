import { useState, type FormEvent } from 'react'
import { MENTOR_DOMAINS, createMentorApplicationSchema } from '@etra/validators'
import { Card } from '../components/Card/Card'
import { Button } from '../components/Button/Button'
import {
  InputField,
  SelectField,
  TextAreaField,
} from '../components/InputField/InputField'
import { backendPostForm, backendErrorMessage } from '../lib/backendClient'
import { AnalyticsEvent, track } from '../../lib/analytics'
import './mentor-applications.css'

export function MentorApplicationForm() {
  const [receipt, setReceipt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form.entries())
    const parsed = createMentorApplicationSchema.safeParse(values)
    if (!parsed.success) {
      setError(parsed.error.issues.map((item) => item.message).join('، '))
      return
    }
    const file = form.get('cv')
    if (
      !(file instanceof File) ||
      !file.size ||
      file.size > 2 * 1024 * 1024 ||
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setError('أرفق سيرة ذاتية بصيغة PDF لا يتجاوز حجمها ٢ ميغابايت.')
      return
    }
    const payload = new FormData()
    for (const [key, value] of Object.entries(parsed.data))
      if (value !== undefined) payload.set(key, String(value))
    payload.set('cv', file)
    setBusy(true)
    setError(null)
    try {
      const result = await backendPostForm<{ id: string }>(
        '/mentor-applications/submit',
        payload,
      )
      setReceipt(result.id)
      track(AnalyticsEvent.MENTOR_APPLICATION_SUBMITTED)
    } catch (err) {
      setError(
        backendErrorMessage(
          err,
          'تعذّر إرسال الطلب. بقيت بياناتك في النموذج؛ حاول مجدداً.',
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  if (receipt)
    return (
      <Card>
        <div className="mentor-apply-success" role="status">
          <h3>وصلنا طلب انضمامك للإرشاد</h3>
          <p>
            حُفظت بياناتك وسيرتك الذاتية ليطّلع عليها فريق إترا. سنبلغك بنتيجة
            المراجعة عبر بريدك الإلكتروني.
          </p>
          <p>
            رقم طلبك: <code dir="ltr">{receipt}</code>
          </p>
          <p>عند القبول تصلك تعليمات الدخول إلى حساب المرشد.</p>
        </div>
      </Card>
    )
  return (
    <Card>
      <form className="mentor-apply-form" onSubmit={submit} aria-busy={busy}>
        <header>
          <h3>عرّفنا بخبرتك</h3>
          <p>
            نبحث عن خبرة عملية وقدرة على تقديم معرفة مرتبطة باحتياجات سوق العمل.
            الحقول المعلّمة بنجمة مطلوبة.
          </p>
        </header>
        <fieldset disabled={busy}>
          <legend>١. بيانات التواصل</legend>
          <div className="mentor-apply-grid">
            <InputField
              id="ma-name"
              name="fullName"
              label="الاسم الكامل *"
              autoComplete="name"
              minLength={3}
              maxLength={120}
              required
            />
            <InputField
              id="ma-email"
              name="email"
              type="email"
              label="البريد الإلكتروني *"
              autoComplete="email"
              required
            />
            <InputField
              id="ma-phone"
              name="phone"
              type="tel"
              label="رقم الجوال (اختياري)"
              autoComplete="tel"
              placeholder="05xxxxxxxx"
            />
            <InputField
              id="ma-city"
              name="city"
              label="المدينة (اختياري)"
              maxLength={80}
            />
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>٢. الخبرة والتخصص</legend>
          <div className="mentor-apply-grid">
            <SelectField
              id="ma-domain"
              name="domain"
              label="المجال الرئيسي *"
              required
              defaultValue=""
            >
              <option value="" disabled>
                اختر المجال
              </option>
              {MENTOR_DOMAINS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </SelectField>
            <InputField
              id="ma-years"
              name="yearsOfExperience"
              type="number"
              min={0}
              max={60}
              step={1}
              label="سنوات الخبرة *"
              required
            />
            <InputField
              id="ma-qualification"
              name="qualification"
              label="المؤهل أو الشهادات المهنية (اختياري)"
              maxLength={160}
            />
            <InputField
              id="ma-link"
              name="link"
              type="url"
              label="رابط مهني أو معرض أعمال (اختياري)"
              placeholder="https://..."
            />
          </div>
          <TextAreaField
            id="ma-bio"
            name="bio"
            label="نبذة عنك وإنجازاتك العملية *"
            minLength={40}
            maxLength={1200}
            required
            rows={5}
            placeholder="عرّفنا بتخصصك، وأبرز مشروع عملت عليه، والقيمة التي تستطيع تقديمها للمتعلّمين. من ٤٠ إلى ١٢٠٠ حرف."
          />
        </fieldset>
        <fieldset disabled={busy}>
          <legend>٣. ما ترغب في تقديمه</legend>
          <TextAreaField
            id="ma-topics"
            name="topics"
            label="الموضوعات التي يمكنك تقديمها (اختياري)"
            maxLength={600}
            rows={3}
            placeholder="مثال: أساسيات الشبكات، تصميم شبكات المؤسسات، مشاريع عملية…"
          />
          <TextAreaField
            id="ma-teaching"
            name="teachingExperience"
            label="خبرتك في التدريب أو الإرشاد (اختياري)"
            maxLength={2000}
            rows={3}
            placeholder="اذكر تجاربك، الفئة التي درّبتها، وطريقتك في تبسيط المعلومة. نرحب أيضًا بمن يبدأ تجربة الإرشاد."
          />
          <InputField
            id="ma-hours"
            name="weeklyHours"
            type="number"
            min={1}
            max={40}
            step={1}
            label="الساعات المتاحة أسبوعيًا *"
            required
          />
        </fieldset>
        <fieldset disabled={busy}>
          <legend>٤. السيرة الذاتية</legend>
          <label htmlFor="ma-cv">أرفق سيرتك الذاتية بصيغة PDF *</label>
          <input
            id="ma-cv"
            name="cv"
            type="file"
            accept="application/pdf,.pdf"
            required
            aria-describedby="ma-cv-help"
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? '')}
          />
          <p id="ma-cv-help" className="etra-small">
            حتى ٢ ميغابايت و٣٠ صفحة، دون كلمة مرور. الملف متاح لإدارة إترا فقط
            لمراجعة طلبك.
          </p>
          {fileName ? (
            <p>
              الملف المختار: <bdi>{fileName}</bdi>
            </p>
          ) : null}
        </fieldset>
        <p className="etra-small">
          تقديم الطلب لا يعني القبول. يتواصل معك فريق إترا لمناقشة التفاصيل
          والسياسات والترتيبات المالية قبل بدء التعاون.
        </p>
        {error ? (
          <p role="alert" className="register-page__error">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="primary" block disabled={busy}>
          {busy ? 'جارٍ رفع السيرة وإرسال الطلب…' : 'إرسال طلب الانضمام'}
        </Button>
      </form>
    </Card>
  )
}
