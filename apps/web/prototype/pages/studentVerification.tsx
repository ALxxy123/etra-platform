import { useEffect, useState } from 'react'
import { GraduationCap } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPost } from '../lib/backendClient'
import { formatArPercent } from '../lib/formatAr'
import { uploadFileToStorage } from '../lib/storageUpload'
import {
  NO_PROGRAM,
  programIsLive,
  verificationPeriodLabel,
  type StudentProgram,
} from '../lib/studentProgram'
import { useBackendResource } from '../lib/useBackendResource'
import {
  NO_UNIVERSITIES,
  RESEND_COOLDOWN_SECONDS,
  formatCooldown,
  formatVerifiedUntil,
  methodLabel,
  stageOf,
  validateCode,
  validateUniversityEmail,
  type StudentStatus,
  type SupportedUniversity,
} from '../lib/studentVerification'
import './student-verification.css'

/**
 * التوثيق الطلابي — شاشة واحدة بأربع حالات.
 *
 * ### لماذا شاشة واحدة لا معالج بخطوات
 *
 * الحالة الصحيحة تُشتقّ من الخادم في كل تحميل (`stageOf`)، فلا يعلق المستخدم
 * في خطوة انتهت. ومعالج متعدّد الصفحات كان سيحتاج حفظ موضعه محلياً — وهو
 * ما يفترق عن الخادم بعد إعادة تحميل فيرى الموثَّق نموذج إدخال بريد.
 *
 * ### الخصم لا يُحسب هنا
 *
 * `discountPct` تُعرض كما جاءت من الخادم. المبلغ المستحق كلّه من
 * `POST /payments/quote` عند الشراء.
 */

const NO_STATUS: StudentStatus | null = null

export function StudentVerification() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeRequested, setCodeRequested] = useState(false)
  const [unsupported, setUnsupported] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  const [proofUrl, setProofUrl] = useState('')
  const [proofName, setProofName] = useState('')
  const [uploading, setUploading] = useState(false)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const statusResource = useBackendResource<StudentStatus | null>({
    path: '/student-verification/me',
    initial: NO_STATUS,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل حالة التوثيق.',
  })
  const universities = useBackendResource<SupportedUniversity[]>({
    path: '/student-verification/universities',
    initial: NO_UNIVERSITIES,
    auth: false,
    isEmpty: (items) => items.length === 0,
    errorMessage: '',
  })

  /*
   * تفاصيل البرنامج من مسار عام — النسبة والمدة إعدادان في الخادم.
   * يفشل صامتاً: غياب الشرح لا يمنع التوثيق، ورسالة خطأ فوق النموذج تُقلق
   * بلا سبب يخصّ المستخدم.
   */
  const program = useBackendResource<StudentProgram>({
    path: '/student-verification/program',
    initial: NO_PROGRAM,
    auth: false,
    isEmpty: () => false,
    errorMessage: '',
  })

  const status = statusResource.data
  const stage = stageOf(status, { codeRequested, unsupported })
  const periodLabel = verificationPeriodLabel(program.data.verificationMonths)

  // عدّاد التهدئة — يمنع ضغطاً يُرفض بـ429 قبل أن يقع.
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  async function requestCode() {
    const problem = validateUniversityEmail(email)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await backendPost<{
        supported: boolean
        sent: boolean
        universityName?: string
      }>('/student-verification/request-otp', {
        universityEmail: email.trim().toLowerCase(),
      })

      if (!result.supported) {
        // ليس خطأً: جامعته غير مسجّلة بعد، فيُفتح مسار الإثبات.
        setUnsupported(true)
        setNotice(null)
        return
      }

      setCodeRequested(true)
      setCooldown(RESEND_COOLDOWN_SECONDS)
      setNotice(
        `أرسلنا رمزاً إلى بريدك الجامعي${
          result.universityName ? ` (${result.universityName})` : ''
        }. تحقّق من صندوق الوارد ومجلد المهملات.`,
      )
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إرسال الرمز.'))
    } finally {
      setBusy(false)
    }
  }

  async function submitCode() {
    const problem = validateCode(code)
    if (problem) {
      setError(problem)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await backendPost('/student-verification/verify-otp', {
        code: code.trim(),
      })
      setCode('')
      setCodeRequested(false)
      setNotice('تم توثيق حسابك كطالب.')
      statusResource.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر التحقق من الرمز.'))
    } finally {
      setBusy(false)
    }
  }

  async function pickProof(file: File | undefined) {
    if (!file) return
    setUploading(true)
    setError(null)
    try {
      const url = await uploadFileToStorage(file)
      setProofUrl(url)
      setProofName(file.name)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر رفع الملف.'))
    } finally {
      setUploading(false)
    }
  }

  async function submitProof() {
    if (!proofUrl) {
      setError('ارفع صورة البطاقة الجامعية أولاً.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await backendPost('/student-verification/proof', {
        proofUrl,
        universityName: proofName.trim() || undefined,
        universityEmail: email.trim() ? email.trim().toLowerCase() : undefined,
      })
      setProofUrl('')
      setUnsupported(false)
      setNotice('استلمنا طلبك. تصلك النتيجة بإشعار بعد المراجعة.')
      statusResource.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر إرسال الطلب.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Container>
      <PageHeader
        title="التوثيق الطلابي"
        subtitle="وثّق بريدك الجامعي لتفعيل خصم الطالب على مشترياتك."
      />

      {error ? (
        <p className="etra-small" role="alert" style={{ fontWeight: 700 }}>
          {error}
        </p>
      ) : null}
      {notice && !error ? (
        <p className="etra-small" role="status">
          {notice}
        </p>
      ) : null}

      <DashboardResourceState
        state={statusResource}
        emptyTitle=""
        onRetry={statusResource.retry}
      >
        {() => (
          <>
            {stage === 'verified' && status ? (
              <Card className="student-verify__done">
                <GraduationCap size={40} aria-hidden />
                <h2>حسابك موثَّق كطالب</h2>
                <Badge tone="success">
                  خصم {formatArPercent(status.discountPct)}
                </Badge>
                <dl className="student-verify__facts">
                  {status.university ? (
                    <>
                      <dt>الجامعة</dt>
                      <dd>{status.university.name}</dd>
                    </>
                  ) : null}
                  {status.studentEmail ? (
                    <>
                      <dt>البريد الجامعي</dt>
                      {/* بريد لاتيني وسط واجهة عربية — يحتاج اتجاهه */}
                      <dd dir="ltr">{status.studentEmail}</dd>
                    </>
                  ) : null}
                  {formatVerifiedUntil(status.verifiedUntil) ? (
                    <>
                      <dt>سارٍ حتى</dt>
                      <dd>{formatVerifiedUntil(status.verifiedUntil)}</dd>
                    </>
                  ) : null}
                  {methodLabel(status.method) ? (
                    <>
                      <dt>طريقة التوثيق</dt>
                      <dd>{methodLabel(status.method)}</dd>
                    </>
                  ) : null}
                </dl>
                <p className="student-verify__hint">
                  الخصم يُطبَّق تلقائياً عند الشراء — لا حاجة لكود.
                  وستحتاج إعادة التوثيق بعد انتهاء المدة.
                </p>
              </Card>
            ) : null}

            {stage === 'pending-proof' && status?.pendingProof ? (
              <Card className="student-verify__done">
                <h2>طلبك قيد المراجعة</h2>
                <Badge tone="warning">بانتظار الإدارة</Badge>
                <p className="student-verify__hint">
                  استلمنا إثباتك
                  {status.pendingProof.universityNameRaw
                    ? ` لـ«${status.pendingProof.universityNameRaw}»`
                    : ''}
                  . تصلك النتيجة بإشعار داخل المنصة.
                </p>
              </Card>
            ) : null}

            {stage === 'idle' ? (
              <div className="student-verify__intro">
                <Card style={{ display: 'grid', gap: 12 }}>
                  <InputField
                    id="uni-email"
                    label="بريدك الجامعي"
                    value={email}
                    placeholder="student@ksu.edu.sa"
                    dir="ltr"
                    inputMode="email"
                    autoComplete="email"
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <div>
                    <Button
                      variant="primary"
                      onClick={requestCode}
                      disabled={busy}
                    >
                      {busy ? 'جارٍ الإرسال...' : 'أرسل رمز التحقق'}
                    </Button>
                  </div>
                  {universities.data.length > 0 ? (
                    <p className="student-verify__hint">
                      الجامعات المدعومة حالياً:{' '}
                      {universities.data.map((u) => u.name).join('، ')}. جامعتك
                      غير مذكورة؟ اكتب بريدك وسنفتح لك مسار رفع الإثبات.
                    </p>
                  ) : null}
                </Card>

                {/*
                  شرح البرنامج قبل الطلب لا بعده.
                  كانت الصفحة حقلاً وزرّاً ثم فراغاً: يُطلب من الطالب بريده
                  الجامعي بلا أن يعرف ما يكسبه ولا كم يدوم ولا ماذا لو كانت
                  جامعته غير مسجّلة.

                  ⚠️ **لا نسبة مكتوبة هنا.** مقدار الخصم إعدادٌ في الخادم
                  يغيّره الأدمن، وكتابته في الواجهة تجعلها تكذب يوم يتغيّر.
                  يُعرض الرقم حين يوفّره مسار الخادم العام.
                */}
                <Card className="student-verify__program">
                  <h2 className="student-verify__title">كيف يعمل خصم الطالب</h2>
                  {/*
                    النسبة من الخادم لا من نصّ مكتوب: `finance.studentDiscountPct`
                    إعدادٌ يغيّره الأدمن، وكتابته هنا تجعل الصفحة تكذب يوم يتغيّر.
                    وتُخفى حين تكون صفراً — إشهار «خصم ٠٪» أسوأ من الصمت.
                  */}
                  {programIsLive(program.data) ? (
                    <p className="student-verify__headline">
                      <strong>
                        {formatArPercent(program.data.discountPct)}
                      </strong>
                      <span>خصم على الدورات والمعسكرات</span>
                    </p>
                  ) : null}
                  <ol className="student-verify__steps">
                    <li>
                      <strong>وثّق بريدك الجامعي</strong>
                      <span>
                        نرسل رمزاً إلى بريد جامعتك للتأكّد أنه لك. وإن كانت
                        جامعتك غير مسجّلة بعد، ترفع إثباتاً وتراجعه الإدارة.
                      </span>
                    </li>
                    <li>
                      <strong>يُفعَّل الخصم على حسابك</strong>
                      <span>
                        بمجرّد التوثيق يصبح حسابك حساب طالب — بلا كود ولا طلب
                        إضافي.
                      </span>
                    </li>
                    <li>
                      <strong>يُخصم تلقائياً عند الشراء</strong>
                      <span>
                        يشمل شراء الدورات والمعسكرات. وإن استخدمت كوبوناً،
                        يُطبَّق خصم الطالب أولاً ثم يُحسب الكوبون على المبلغ
                        بعده.
                      </span>
                    </li>
                  </ol>
                  <p className="student-verify__hint">
                    {periodLabel
                      ? `التوثيق سارٍ ${periodLabel} ثم يُطلب تجديده — لأن الطالب يتخرّج.`
                      : 'التوثيق سارٍ لمدّة محدودة ثم يُطلب تجديده — لأن الطالب يتخرّج.'}{' '}
                    تجد تاريخ انتهائه في هذه الصفحة بعد التوثيق.
                  </p>
                </Card>
              </div>
            ) : null}

            {stage === 'awaiting-code' ? (
              <Card style={{ display: 'grid', gap: 12 }}>
                <p className="student-verify__hint">
                  أدخل الرمز المرسل إلى <span dir="ltr">{email}</span>
                </p>
                <InputField
                  id="uni-code"
                  label="رمز التحقق"
                  value={code}
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  style={{
                    direction: 'ltr',
                    textAlign: 'center',
                    letterSpacing: 12,
                  }}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button variant="primary" onClick={submitCode} disabled={busy}>
                    {busy ? 'جارٍ التحقق...' : 'تأكيد'}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={requestCode}
                    disabled={busy || cooldown > 0}
                  >
                    {cooldown > 0
                      ? `إعادة الإرسال بعد ${formatCooldown(cooldown)}`
                      : 'إعادة إرسال الرمز'}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setCodeRequested(false)
                      setCode('')
                      setNotice(null)
                    }}
                  >
                    تغيير البريد
                  </Button>
                </div>
                <p className="student-verify__hint">
                  لم يصلك الرمز ولا تستطيع استلام بريد جامعتك؟{' '}
                  <button
                    type="button"
                    className="student-verify__link"
                    onClick={() => setUnsupported(true)}
                  >
                    ارفع إثباتاً بدلاً منه
                  </button>
                </p>
              </Card>
            ) : null}

            {stage === 'unsupported' ? (
              <Card style={{ display: 'grid', gap: 12 }}>
                <h2 className="student-verify__title">رفع إثبات طالب</h2>
                <p className="student-verify__hint">
                  جامعتك غير مسجّلة بعد أو تعذّر توثيق بريدها. ارفع صورة بطاقتك
                  الجامعية أو تعريفاً حديثاً، وتراجعه الإدارة يدوياً.
                </p>
                <InputField
                  id="proof-university"
                  label="اسم الجامعة"
                  value={proofName}
                  placeholder="جامعة ..."
                  onChange={(e) => setProofName(e.target.value)}
                />
                <div className="student-verify__upload">
                  <label htmlFor="proof-file" className="etra-field__label">
                    صورة الإثبات
                  </label>
                  <input
                    id="proof-file"
                    type="file"
                    accept="image/*,application/pdf"
                    disabled={uploading}
                    onChange={(e) => pickProof(e.target.files?.[0])}
                  />
                  {uploading ? (
                    <span className="student-verify__hint">جارٍ الرفع...</span>
                  ) : null}
                  {proofUrl ? (
                    <span className="student-verify__hint">
                      ✔ رُفع الملف. يمكنك الإرسال الآن.
                    </span>
                  ) : null}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    variant="primary"
                    onClick={submitProof}
                    disabled={busy || uploading || !proofUrl}
                  >
                    {busy ? 'جارٍ الإرسال...' : 'إرسال للمراجعة'}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setUnsupported(false)
                      setError(null)
                    }}
                  >
                    رجوع
                  </Button>
                </div>
              </Card>
            ) : null}
          </>
        )}
      </DashboardResourceState>
    </Container>
  )
}
