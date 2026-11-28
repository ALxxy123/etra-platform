import { useEffect, useState } from 'react'
import { FileCheck2, GraduationCap, Upload } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { InputField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import {
  backendErrorMessage,
  backendPost,
  backendPostForm,
} from '../lib/backendClient'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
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

/**
 * يطابق `STUDENT_PROOF_MAX_BYTES` في الباكند — الخادم هو الحارس، ويستنتج
 * النوع من محتوى الملف لا من هذه القائمة.
 */
const PROOF_MAX_MB = 8
const PROOF_MAX_BYTES = PROOF_MAX_MB * 1024 * 1024
const PROOF_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]

/*
 * ما يُقبل إثباتاً وما لا يُقبل.
 *
 * كان الشرح سطراً واحداً («ارفع صورة بطاقتك الجامعية أو تعريفاً حديثاً»)،
 * فيرفع الطالب لقطةَ شاشة مقصوصة أو وثيقةً منتهية، فتُرفض بعد يومين وتعاد
 * الدورة كلّها. الصريح هنا يوفّر جولة مراجعة كاملة.
 */
const PROOF_ACCEPTED = [
  'بطاقة جامعية سارية يظهر فيها اسمك واسم الجامعة بوضوح',
  'وثيقة «تعريف بالطالب» من بوابة جامعتك',
  'سجل أكاديمي أو جدول دراسي يحمل اسمك والفصل الحالي',
  'إشعار قبول حديث إن كنت مستجدّاً ولم تُصدر بطاقتك بعد',
]

const PROOF_REJECTED = [
  'لقطة شاشة مقصوصة لا يظهر فيها اسمك أو اسم الجامعة',
  'صورة غير واضحة أو ينقصها جزء من الوثيقة',
  'وثيقة انتهت صلاحيتها أو تخصّ فصلاً دراسياً سابقاً',
]

export function StudentVerification() {
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeRequested, setCodeRequested] = useState(false)
  const [unsupported, setUnsupported] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  /**
   * الوثيقة تبقى في المتصفح حتى «إرسال للمراجعة»، ثم تُرسل مع الطلب نفسه
   * فتُحفظ خاصّة. كانت تُرفع فور اختيارها إلى التخزين العام.
   */
  const [proofFile, setProofFile] = useState<File | null>(null)
  /**
   * اسم الجامعة كما كتبه الطالب — **منفصل عن اسم الملف**.
   *
   * كان الحقلان حالةً واحدة، فاختيارُ ملفٍ يدهس ما كتبه المستخدم ويُرسل
   * `IMG_2201.jpg` إلى الإدارة على أنه اسم الجامعة.
   */
  const [proofName, setProofName] = useState('')
  const [proofFileName, setProofFileName] = useState('')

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
    // الفحص قبل الرفع: رفعُ ٢٠MB ثم رفضها يهدر باقة الطالب ووقته.
    if (file.size > PROOF_MAX_BYTES) {
      setError(
        `حجم الملف يتجاوز ${PROOF_MAX_MB} ميغابايت. صوّر الوثيقة بجودة أقل أو اقتصّ الصورة على الوثيقة وحدها.`,
      )
      return
    }
    if (!PROOF_TYPES.includes(file.type)) {
      setError('الصيغ المقبولة: JPG أو PNG أو WEBP أو PDF.')
      return
    }
    setError(null)
    setProofFile(file)
    setProofFileName(file.name)
  }

  async function submitProof() {
    if (!proofFile) {
      setError('ارفع صورة البطاقة الجامعية أولاً.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const form = new FormData()
      form.append('proof', proofFile)
      if (proofName.trim()) form.append('universityName', proofName.trim())
      if (email.trim()) form.append('universityEmail', email.trim().toLowerCase())
      await backendPostForm('/student-verification/proof', form, true)
      setProofFile(null)
      setProofFileName('')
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
                  {/*
                    عدّاد ثم قائمة مطويّة لا سطرٌ يسرد عشرات الجامعات مفصولة
                    بفواصل: القائمة الكاملة جدارُ نصّ لا يقرؤه أحد، والعدد
                    وحده يجيب سؤال «هل جامعتي معنا؟» لمن يريد التأكّد.
                  */}
                  {universities.data.length > 0 ? (
                    <div className="student-verify__unis">
                      <details>
                        <summary>
                          ندعم {formatArNumber(universities.data.length)} جامعة
                          سعودية — اعرض القائمة
                        </summary>
                        <ul className="student-verify__uni-list">
                          {universities.data.map((u) => (
                            <li key={u.id}>{u.name}</li>
                          ))}
                        </ul>
                      </details>
                      <p className="student-verify__hint">
                        جامعتك غير مذكورة؟ اكتب بريدك وسنفتح لك مسار رفع
                        الإثبات.
                      </p>
                    </div>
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
                      <span>على المعسكرات والورش</span>
                    </p>
                  ) : null}
                  <ol className="student-verify__steps">
                    <li>
                      <strong>وثّق بريدك الجامعي</strong>
                      <span>
                        يصلك رمز على بريد جامعتك، تُدخله هنا. وإن لم تكن جامعتك
                        مسجّلة، ترفع إثباتاً وتراجعه الإدارة.
                      </span>
                    </li>
                    <li>
                      <strong>يُفعَّل خصمك فوراً</strong>
                      <span>
                        يصير حسابك حساب طالب — بلا كود ولا طلب إضافي.
                      </span>
                    </li>
                    <li>
                      <strong>يُطبَّق عند الشراء</strong>
                      <span>
                        ومع الكوبون: خصم الطالب أولاً، ثم يُحسب الكوبون على
                        الباقي.
                      </span>
                    </li>
                  </ol>
                  <p className="student-verify__hint">
                    {periodLabel
                      ? `صلاحية التوثيق ${periodLabel}، ثم تجدّده بخطوة واحدة.`
                      : 'للتوثيق مدّة صلاحية، تجدّده بعدها بخطوة واحدة.'}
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
              <Card className="student-verify__proof">
                <h2 className="student-verify__title">رفع إثبات طالب</h2>
                <p className="student-verify__hint">
                  جامعتك غير مسجّلة بعد أو تعذّر توثيق بريدها. ارفع وثيقة تُثبت
                  أنك طالب مقيّد هذا الفصل، وتراجعها الإدارة يدوياً.
                </p>

                <div className="student-verify__criteria">
                  <div className="student-verify__criteria-col">
                    <h3>يُقبل</h3>
                    <ul className="student-verify__list student-verify__list--ok">
                      {PROOF_ACCEPTED.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="student-verify__criteria-col">
                    <h3>لا يُقبل</h3>
                    <ul className="student-verify__list student-verify__list--no">
                      {PROOF_REJECTED.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <InputField
                  id="proof-university"
                  label="اسم الجامعة"
                  value={proofName}
                  placeholder="جامعة ..."
                  onChange={(e) => setProofName(e.target.value)}
                />
                <div className="student-verify__upload">
                  <span className="etra-field__label">ملف الإثبات</span>
                  {/*
                    قائمة صيغ صريحة لا `image/*`: الأخيرة تسمح لآيفون باختيار
                    HEIC الذي يرفضه الخادم، فيرى الطالب رسالة تقنية بعد رفعٍ
                    كامل بدل أن يُمنَع الاختيار من أوّله.
                    الحقل مخفيّ بصرياً فقط (يبقى قابلاً للتركيز ولقارئ الشاشة)،
                    والمربّع الظاهر هو <label> له فيفتح منتقي الملفات عند لمسه:
                    زرّ المتصفح الأصلي «اختيار ملف» لا يبدو قابلاً للضغط على الجوال.
                  */}
                  <input
                    id="proof-file"
                    className="student-verify__file-input"
                    type="file"
                    accept={PROOF_TYPES.join(',')}
                    disabled={busy}
                    aria-describedby="proof-file-hint"
                    onChange={(e) => {
                      pickProof(e.target.files?.[0])
                      // يسمح باختيار الملف نفسه مجدداً بعد رفضه أو تغييره.
                      e.target.value = ''
                    }}
                  />
                  <label
                    htmlFor="proof-file"
                    className={`student-verify__dropzone${
                      proofFile ? ' student-verify__dropzone--picked' : ''
                    }`}
                  >
                    {proofFile ? (
                      <FileCheck2 size={26} aria-hidden="true" />
                    ) : (
                      <Upload size={26} aria-hidden="true" />
                    )}
                    {proofFile ? (
                      <>
                        <span className="student-verify__dropzone-title">
                          {proofFileName}
                        </span>
                        <span className="student-verify__dropzone-action">
                          اضغط لتغيير الملف
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="student-verify__dropzone-title">
                          اضغط هنا لاختيار ملف الإثبات
                        </span>
                        <span className="student-verify__dropzone-sub">
                          صورة من جهازك أو الكاميرا، أو ملف PDF
                        </span>
                      </>
                    )}
                  </label>
                  <span id="proof-file-hint" className="student-verify__hint">
                    JPG أو PNG أو WEBP أو PDF، بحدّ أقصى{' '}
                    {formatArNumber(PROOF_MAX_MB)} ميغابايت. تُستخدم الوثيقة
                    للمراجعة فقط ولا تُنشر.
                  </span>
                  {proofFile ? (
                    <span className="student-verify__ok" role="status">
                      ✔ تم اختيار الملف. يمكنك الإرسال الآن.
                    </span>
                  ) : null}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    variant="primary"
                    onClick={submitProof}
                    disabled={busy || !proofFile}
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
