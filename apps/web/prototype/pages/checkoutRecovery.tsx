import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { readPaymentId } from '../../app/payment/callback/paymentId'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { ensureFreshSession } from '../lib/backendClient'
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
  const resource = useBackendResource<CheckoutRecovery | null>({
    path: `/payments/mine/${id}/resume`, initial: null,
    isEmpty: (value) => value === null, errorMessage: 'تعذّر تحميل حالة عملية الشراء.',
  })
  if (resource.status === 'loading') return <p role="status">جارٍ التحقق من العملية…</p>
  if (resource.errorStatus === 404 || resource.status === 'empty') return <Unavailable />
  const checkout = resource.data
  if (!checkout) return <><p role="alert">تعذّر تحميل حالة العملية.</p><Button onClick={resource.retry}>إعادة المحاولة</Button></>

  return <>
    <h2>{checkout.title}</h2>
    {checkout.state === 'payable' && <>
      <p>صفحة الدفع ما زالت متاحة لهذه العملية.</p>
      <a className="etra-btn etra-btn--primary etra-btn--md" href={checkout.paymentUrl} rel="noreferrer">متابعة الدفع</a>
    </>}
    {checkout.state === 'restart' && <>
      <p>صفحة الدفع السابقة غير متاحة الآن. يمكنك مراجعة السعر وخيارات الشراء الحالية من صفحة المعسكر.</p>
      <Button to={checkout.coursePath}>عرض المعسكر</Button>
    </>}
    {(checkout.state === 'finished' || checkout.state === 'review') && <>
      <p>{checkout.state === 'review' ? 'لا يمكن متابعة الدفع بهذا الرابط حاليًا. تابع حالة العملية قبل الدفع مجددًا.' : 'يمكنك الاطّلاع على نتيجة العملية من حسابك.'}</p>
      <a className="etra-btn etra-btn--primary etra-btn--md" href={checkout.resultPath}>عرض الحالة</a>
      {checkout.state === 'review' && <>
        <Button variant="secondary" onClick={resource.retry}>تحديث حالة العملية</Button>
        <Button variant="ghost" to="/student/support">تواصل مع الدعم</Button>
      </>}
    </>}
    {checkout.state === 'unavailable' && <>
      <p>الشراء غير متاح حاليًا لهذا المعسكر.</p><Button to="/bootcamps">تصفّح المعسكرات</Button>
    </>}
    <Button variant="ghost" to="/student/email-preferences">تفضيلات التذكيرات</Button>
  </>
}
