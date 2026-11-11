import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { readPaymentId } from '../../app/payment/callback/paymentId'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { backendPost, ensureFreshSession } from '../lib/backendClient'
import { authPath } from '../lib/enrollmentIntent'
import { useBackendResource } from '../lib/useBackendResource'
import './checkoutRecovery.css'

type CheckoutRecovery = { title: string; coursePath: string } & (
  | { state: 'payable'; paymentUrl: string }
  | { state: 'finished' | 'review'; resultPath: string }
  | { state: 'restart' | 'unavailable' }
)

export function CheckoutRecoveryPage() {
  const [params] = useSearchParams()
  const id = readPaymentId(params.get('paymentId'))
  return (
    <Container>
      <Card className="checkout-recovery" dir="rtl">
        <h1>مراجعة عملية الشراء</h1>
        {id ? <CheckoutRecoverySession key={id} id={id} /> : <Unavailable />}
      </Card>
    </Container>
  )
}

function Unavailable() {
  return <><p>تعذّر العثور على عملية الشراء في حسابك.</p><Button to="/bootcamps">تصفّح المعسكرات</Button></>
}

function CheckoutRecoverySession({ id }: { id: string }) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null)
  useEffect(() => {
    let cancelled = false
    void ensureFreshSession().then((ok) => { if (!cancelled) setAuthenticated(ok) })
    return () => { cancelled = true }
  }, [])

  if (authenticated === null) return <p role="status">جارٍ التحقق من الجلسة…</p>
  if (!authenticated) return <>
    <p>سجّل الدخول بالحساب الذي بدأت به عملية الشراء.</p>
    <Button to={authPath('/login', `/payment/resume?paymentId=${id}`)}>تسجيل الدخول</Button>
  </>
  return <CheckoutRecoveryDetails id={id} />
}

function CheckoutRecoveryDetails({ id }: { id: string }) {
  const path = `/payments/mine/${id}/resume`
  const [refreshed, setRefreshed] = useState<CheckoutRecovery | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  const resource = useBackendResource<CheckoutRecovery | null>({
    path, initial: null,
    isEmpty: (value) => value === null, errorMessage: 'تعذّر تحميل حالة عملية الشراء.',
  })
  if (resource.status === 'loading') return <p role="status">جارٍ التحقق من العملية…</p>
  if (resource.errorStatus === 404 || resource.status === 'empty') return <Unavailable />
  const checkout = refreshed ?? resource.data
  if (!checkout) return <><p role="alert">تعذّر تحميل حالة العملية.</p><Button onClick={resource.retry}>إعادة المحاولة</Button></>

  async function refreshCheckout() {
    setChecking(true)
    setCheckFailed(false)
    try {
      setRefreshed(await backendPost<CheckoutRecovery>(path, {}))
    } catch {
      setCheckFailed(true)
    } finally {
      setChecking(false)
    }
  }

  return <>
    <h2>{checkout.title}</h2>
    {checkout.state === 'payable' && <>
      <p>صفحة الدفع ما زالت متاحة لهذه العملية.</p>
      <a className="etra-btn etra-btn--primary etra-btn--md" href={checkout.paymentUrl} rel="noreferrer">متابعة الدفع</a>
    </>}
    {checkout.state === 'restart' && <>
      <p>يمكنك الرجوع إلى المعسكر لمراجعة السعر والبدء من جديد.</p>
      <Button to={checkout.coursePath}>العودة للدفع</Button>
    </>}
    {(checkout.state === 'finished' || checkout.state === 'review') && <>
      <p role="status">{checkout.state === 'review'
        ? refreshed
          ? 'العملية السابقة ما زالت تمنع دفعًا جديدًا. إذا استمرّت هذه الحالة، تواصل مع الدعم لمراجعتها.'
          : 'تحقّق من العملية مع بوابة الدفع لمعرفة ما إذا كان بإمكانك المتابعة.'
        : 'يمكنك الاطّلاع على نتيجة العملية من حسابك.'}</p>
      <a className="etra-btn etra-btn--primary etra-btn--md" href={checkout.resultPath}>عرض الحالة</a>
      {checkout.state === 'review' && <>
        <Button variant="secondary" disabled={checking} onClick={() => void refreshCheckout()}>
          {checking ? 'جارٍ التحقق…' : 'التحقّق لدى بوابة الدفع'}
        </Button>
        <Button variant="ghost" to="/student/support">تواصل مع الدعم</Button>
        {checkFailed && <p role="alert">تعذّر التحقق الآن. حاول مجددًا بعد قليل.</p>}
      </>}
    </>}
    {checkout.state === 'unavailable' && <>
      <p>الشراء غير متاح حاليًا لهذا المعسكر.</p><Button to="/bootcamps">تصفّح المعسكرات</Button>
    </>}
    <Button variant="ghost" to="/student/email-preferences">تفضيلات التذكيرات</Button>
  </>
}
