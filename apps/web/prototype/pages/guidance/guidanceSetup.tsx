import { useState } from 'react'
import { Check } from 'lucide-react'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { ProgressBar } from '../../components/ProgressBar/ProgressBar'
import { backendErrorMessage, backendPatch } from '../../lib/backendClient'
import type { ResourceState } from '../../lib/backendResource'

export type GuidanceSetupStepKey = 'service' | 'track' | 'mentor' | 'content' | 'package' | 'launch' | 'grant'

export interface GuidanceSetupStatus {
  counts: {
    serviceEnabled: boolean
    tracks: number
    mentorTracks: number
    publishedContent: number
    publishedPackages: number
    launchedTracks: number
    activeGrants: number
  }
  steps: { key: GuidanceSetupStepKey; done: boolean }[]
  next: GuidanceSetupStepKey | null
}

const ar = (n: number) => n.toLocaleString('ar-SA')

/** Copy and destinations of the private-trial steps, in the runbook order. */
const STEPS: Record<GuidanceSetupStepKey, { title: string; hint: string; to?: string; action: string; count?: (c: GuidanceSetupStatus['counts']) => string }> = {
  service: {
    title: 'شغّل خدمة الإرشاد',
    hint: 'لا يظهر الإرشاد لأحد بالتشغيل وحده؛ الوصول يبقى بحسب حالة كل مسار والحسابات الممنوحة.',
    action: 'شغّل الإرشاد الآن',
  },
  track: {
    title: 'أضف مساراً ومجاله',
    hint: 'من الكتالوج: المجال ثم المسار. يبدأ كل مسار «قيد الإعداد» لا يراه إلا الفريق.',
    to: '/admin/guidance',
    action: 'افتح الكتالوج',
    count: (c) => `${ar(c.tracks)} مسار`,
  },
  mentor: {
    title: 'اربط مرشداً بالمسار',
    hint: 'المرشد المرتبط بالمسار يجهّز محتواه ومقاطعه، ولا يحتاج صلاحية أدمن.',
    to: '/admin/guidance/mentors',
    action: 'إدارة المرشدين',
    count: (c) => `${ar(c.mentorTracks)} ربط`,
  },
  content: {
    title: 'راجع المحتوى واعتمده وانشره',
    hint: 'يرسله المرشد للمراجعة، ثم تعتمده وتنشره. النشر لا يفتح البيع ولا يُظهر المسار.',
    to: '/admin/guidance',
    action: 'مراجعة المحتوى',
    count: (c) => `${ar(c.publishedContent)} إصدار منشور`,
  },
  package: {
    title: 'جهّز باقة شهرية وانشرها',
    hint: 'السعر والجلسات والاستحقاقات لكل مسار. يحتاجها المنح لتحديد ما يحصل عليه الحساب.',
    to: '/admin/guidance/packages',
    action: 'الباقات',
    count: (c) => `${ar(c.publishedPackages)} باقة منشورة`,
  },
  launch: {
    title: 'اجعل المسار «خاصاً»',
    hint: 'الخاص يفتح المسار للحسابات الممنوحة وحدها. لا تختر «مفتوح» قبل قرار البيع العام.',
    to: '/admin/guidance/access',
    action: 'حالة المسار',
    count: (c) => `${ar(c.launchedTracks)} مسار متاح`,
  },
  grant: {
    title: 'امنح الحسابات المختارة',
    hint: 'ابحث بالاسم أو البريد، واختر المسار والباقة والمدة. لا دفعة ولا فاتورة، ويمكن التمديد والسحب.',
    to: '/admin/guidance/access',
    action: 'منح وصول',
    count: (c) => `${ar(c.activeGrants)} حساب ممنوح`,
  },
}

export function GuidanceSetupChecklist({ setup }: { setup: ResourceState<GuidanceSetupStatus | null> & { retry: () => void } }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const data = setup.status === 'success' ? setup.data : null
  if (!data) return null

  const doneCount = data.steps.filter((step) => step.done).length
  const complete = data.next === null

  async function enableService() {
    setBusy(true)
    setError(null)
    try {
      await backendPatch('/settings/admin', { 'guidance.service.enabled': true })
      setup.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تشغيل الإرشاد. حاول مرة أخرى.'))
    } finally {
      setBusy(false)
    }
  }

  if (complete && !expanded) {
    return (
      <Card className="guidance-setup guidance-setup--done">
        <span className="guidance-setup__check" aria-hidden><Check size={18} strokeWidth={3} /></span>
        <div className="guidance-setup__done-text">
          <strong>التجربة الخاصة جاهزة</strong>
          <span>{ar(data.counts.activeGrants)} حساب ممنوح على {ar(data.counts.launchedTracks)} مسار خاص.</span>
        </div>
        <div className="guidance-setup__done-actions">
          <Button size="sm" variant="secondary" to="/admin/guidance/access">إدارة الوصول</Button>
          <Button size="sm" variant="ghost" onClick={() => setExpanded(true)}>عرض الخطوات</Button>
        </div>
      </Card>
    )
  }

  return (
    <Card className="guidance-setup">
      <div className="guidance-setup__head">
        <div>
          <h2>ابدأ هنا: تجهيز التجربة الخاصة</h2>
          <p>سبع خطوات بالترتيب. كل خطوة تُحسب من بيانات المنصة الفعلية، ولا يُفتح شيء للعامة.</p>
        </div>
        <Badge tone={complete ? 'success' : 'brand'}>{ar(doneCount)} من {ar(data.steps.length)}</Badge>
      </div>
      <ProgressBar value={(doneCount / data.steps.length) * 100} label={`${ar(doneCount)} من ${ar(data.steps.length)} خطوات مكتملة`} />
      {error && <p className="guidance-setup__error" role="alert">{error}</p>}
      <ol className="guidance-setup__steps">
        {data.steps.map((step, index) => {
          const copy = STEPS[step.key]
          const isNext = data.next === step.key
          return (
            <li key={step.key} className={`guidance-setup__step${step.done ? ' is-done' : ''}${isNext ? ' is-next' : ''}`} aria-current={isNext ? 'step' : undefined}>
              <span className="guidance-setup__num" aria-hidden>{step.done ? <Check size={16} strokeWidth={3} /> : ar(index + 1)}</span>
              <div className="guidance-setup__body">
                <strong>{copy.title}</strong>
                <p>{copy.hint}</p>
              </div>
              <div className="guidance-setup__side">
                {step.done
                  ? <Badge tone="success">{copy.count ? copy.count(data.counts) : 'مُشغَّلة'}</Badge>
                  : <Badge tone={isNext ? 'warning' : 'gray'}>{isNext ? 'الخطوة التالية' : 'لم تكتمل'}</Badge>}
                {step.key === 'service'
                  ? !step.done && <Button size="sm" onClick={() => void enableService()} disabled={busy}>{busy ? 'جارٍ التشغيل…' : copy.action}</Button>
                  : copy.to && <Button size="sm" variant={isNext ? 'primary' : 'ghost'} to={copy.to}>{copy.action}</Button>}
              </div>
            </li>
          )
        })}
      </ol>
      {complete && <Button size="sm" variant="ghost" onClick={() => setExpanded(false)}>إخفاء الخطوات</Button>}
    </Card>
  )
}
