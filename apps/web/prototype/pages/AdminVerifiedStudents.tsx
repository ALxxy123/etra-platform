import { useVerificationClock } from '../lib/useVerificationClock'
import { verificationCountdown } from '../lib/verificationCountdown'
import { useEffect, useState } from 'react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { InputField, SelectField } from '../components/InputField/InputField'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Table } from '../components/Table/Table'
import { useBackendResource } from '../lib/useBackendResource'
import { formatVerifiedUntil } from '../lib/studentVerification'

type VerifiedStudent = {
  id: string
  fullName: string
  email: string
  studentEmail: string | null
  studentVerifiedAt: string
  studentVerifiedUntil: string
  studentVerificationMethod: 'UNIVERSITY_EMAIL' | 'MANUAL_PROOF'
  studentUniversity: { id: string; name: string } | null
  verified: boolean
}
type Results = {
  items: VerifiedStudent[]
  total: number
  page: number
  totalPages: number
}
const EMPTY: Results = { items: [], total: 0, page: 1, totalPages: 0 }

export function AdminVerifiedStudents({ refreshKey }: { refreshKey: number }) {
  const now = useVerificationClock()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [q, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [method, setMethod] = useState('all')
  const params = new URLSearchParams({
    page: String(page),
    pageSize: '20',
    q,
    status,
    method,
  })
  const result = useBackendResource<Results>({
    path: `/student-verification/admin/verified?${params}`,
    initial: EMPTY,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل الحسابات الموثّقة.',
  })
  const { retry } = result
  useEffect(() => {
    if (refreshKey) retry()
  }, [refreshKey, retry])
  return (
    <Card style={{ marginBottom: 24, display: 'grid', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <h2 style={{ margin: 0 }}>الحسابات الموثّقة جامعيًا</h2>
        <Button variant="ghost" onClick={retry}>
          تحديث القائمة
        </Button>
      </div>
      <p className="etra-small">
        تظهر هنا الحسابات التي أكملت التحقق بالبريد الجامعي أو بالإثبات اليدوي،
        بما فيها التوثيقات المنتهية. الحسابات المسحوب توثيقها لا تظهر.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          setPage(1)
          setQuery(search.trim())
        }}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 12,
          alignItems: 'end',
        }}
      >
        <InputField
          id="verified-search"
          label="بحث بالاسم أو البريد"
          value={search}
          maxLength={200}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit">بحث</Button>
        <SelectField
          id="verified-status"
          label="حالة التوثيق"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
        >
          <option value="all">كل الحالات</option>
          <option value="active">ساري</option>
          <option value="expired">منتهي</option>
        </SelectField>
        <SelectField
          id="verified-method"
          label="طريقة التوثيق"
          value={method}
          onChange={(e) => {
            setMethod(e.target.value)
            setPage(1)
          }}
        >
          <option value="all">كل الطرق</option>
          <option value="UNIVERSITY_EMAIL">بريد جامعي</option>
          <option value="MANUAL_PROOF">إثبات يدوي</option>
        </SelectField>
      </form>
      <DashboardResourceState
        state={result}
        emptyTitle="لا توجد حسابات موثّقة"
        onRetry={retry}
      >
        {(data) => (
          <>
            <p role="status">
              {data.total.toLocaleString('ar-SA')} حساب يطابق البحث
            </p>
            {data.items.length ? (
              <Table
                rows={data.items}
                rowKey={(row) => row.id}
                columns={[
                  {
                    key: 'user',
                    header: 'الحساب',
                    render: (row) => (
                      <div>
                        {row.fullName}
                        <div className="etra-small" dir="ltr">
                          {row.email}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'email',
                    header: 'البريد الجامعي',
                    render: (row) => (
                      <span dir="ltr">{row.studentEmail ?? '—'}</span>
                    ),
                  },
                  {
                    key: 'university',
                    header: 'الجامعة',
                    render: (row) => row.studentUniversity?.name ?? 'غير محددة',
                  },
                  {
                    key: 'method',
                    header: 'طريقة التوثيق',
                    render: (row) =>
                      row.studentVerificationMethod === 'UNIVERSITY_EMAIL'
                        ? 'بريد جامعي'
                        : 'إثبات يدوي',
                  },
                  {
                    key: 'state',
                    header: 'الحالة',
                    render: (row) => (
                      <Badge
                        tone={
                          row.verified &&
                          Date.parse(row.studentVerifiedUntil) > now
                            ? 'success'
                            : 'gray'
                        }
                      >
                        {row.verified &&
                        Date.parse(row.studentVerifiedUntil) > now
                          ? 'ساري'
                          : 'منتهي'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'date',
                    header: 'تاريخ التفعيل',
                    render: (row) => formatVerifiedUntil(row.studentVerifiedAt),
                  },
                  {
                    key: 'remaining',
                    header: 'المدة المتبقية',
                    render: (row) =>
                      verificationCountdown(row.studentVerifiedUntil, now),
                  },
                  {
                    key: 'expiry',
                    header: 'تاريخ الانتهاء',
                    render: (row) =>
                      formatVerifiedUntil(row.studentVerifiedUntil),
                  },
                ]}
              />
            ) : (
              <p>لا توجد حسابات تطابق البحث.</p>
            )}
            <nav
              aria-label="صفحات الحسابات الموثّقة"
              style={{ display: 'flex', gap: 12, alignItems: 'center' }}
            >
              <Button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                السابق
              </Button>
              <span>
                صفحة {page.toLocaleString('ar-SA')} من{' '}
                {Math.max(1, data.totalPages).toLocaleString('ar-SA')}
              </span>
              <Button
                disabled={page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                التالي
              </Button>
            </nav>
          </>
        )}
      </DashboardResourceState>
    </Card>
  )
}
