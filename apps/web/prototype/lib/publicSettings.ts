import { useEffect, useState } from 'react'
import { backendGet } from './backendClient'

/**
 * الإعدادات العامة — ما يُقرأ بلا مصادقة من `GET /settings/public`.
 *
 * ## لماذا كاش على مستوى الوحدة
 *
 * بوّابات التسجيل تُقرأ من التذييل (الحاضر في كل صفحة عامة) ومن `/mentor-join`
 * ومن `/collaborate` ومن الرئيسية. خطّافٌ يجلب عند كل تركيب كان سيُطلق أربعة
 * طلبات متزامنة لنفس الجسم في أول تحميل. فالوعد يُخزَّن هنا ويتشاركه الجميع،
 * ويُعاد الجلب عند إعادة تحميل الصفحة لا أكثر.
 *
 * ## لماذا نسقط إلى «مفتوح» عند الفشل
 *
 * لو تعذّر الطلب (شبكة، أو الخادم أثناء إعادة نشر) فالخيار بين إخفاء النماذج
 * أو إظهارها. نُظهرها: الإخفاء يحرم زائراً من التقديم بسبب عطبٍ عابر لا بقرار
 * إداري، والحارس الحقيقي لطلبات المرشدين في الخادم على أي حال — فلو كانت
 * البوّابة مغلقة فعلاً رُدّ الطلب بـ403 ورأى الزائر السبب.
 *
 * وهذا يفسّر أيضاً لماذا تُصيّر الصفحات حالة `loading` فارغةً لا نموذجاً:
 * إظهار النموذج ثم سحبه بعد وصول الرد وميضٌ مزعج، والفراغ لأجزاء من الثانية
 * أهون.
 */

export type PublicSettings = {
  'store.name': string
  'store.supportEmail': string
  'plans.monthly.price': number
  'plans.monthly.name': string
  'plans.yearly.price': number
  'plans.yearly.name': string
  'registration.mentorOpen': boolean
  'registration.mentorClosedNote': string
  'registration.ambassadorOpen': boolean
  'registration.ambassadorClosedNote': string
  'registration.bootcampProposalOpen': boolean
  'registration.bootcampProposalClosedNote': string
  'registration.clubPartnershipOpen': boolean
  'registration.clubPartnershipClosedNote': string
}

/** بوّابة واحدة: مفتاحها ومفتاح رسالتها معاً، كي لا يُمرَّر مفتاحان متنافران. */
export type RegistrationGate = {
  openKey: keyof PublicSettings
  noteKey: keyof PublicSettings
}

export const REGISTRATION_GATES = {
  mentor: {
    openKey: 'registration.mentorOpen',
    noteKey: 'registration.mentorClosedNote',
  },
  ambassador: {
    openKey: 'registration.ambassadorOpen',
    noteKey: 'registration.ambassadorClosedNote',
  },
  bootcampProposal: {
    openKey: 'registration.bootcampProposalOpen',
    noteKey: 'registration.bootcampProposalClosedNote',
  },
  clubPartnership: {
    openKey: 'registration.clubPartnershipOpen',
    noteKey: 'registration.clubPartnershipClosedNote',
  },
} as const satisfies Record<string, RegistrationGate>

/** يطابق `default` في كتالوج الخادم — مرجعٌ عند الفشل وقبل وصول الرد. */
const FALLBACK: PublicSettings = {
  'store.name': '',
  'store.supportEmail': '',
  'plans.monthly.price': 0,
  'plans.monthly.name': '',
  'plans.yearly.price': 0,
  'plans.yearly.name': '',
  'registration.mentorOpen': true,
  'registration.mentorClosedNote': '',
  'registration.ambassadorOpen': true,
  'registration.ambassadorClosedNote': '',
  'registration.bootcampProposalOpen': true,
  'registration.bootcampProposalClosedNote': '',
  'registration.clubPartnershipOpen': true,
  'registration.clubPartnershipClosedNote': '',
}

let cached: Promise<PublicSettings> | null = null

function loadPublicSettings(): Promise<PublicSettings> {
  cached ??= backendGet<Partial<PublicSettings>>('/settings/public', false)
    .then((raw) => ({ ...FALLBACK, ...raw }))
    .catch(() => {
      // لا نُبقي الوعد المرفوض في الكاش: الفشل قد يكون عابراً، وتثبيته يحكم
      // على بقية الجلسة بالقيم الافتراضية حتى لو عاد الخادم بعد ثانية.
      cached = null
      return FALLBACK
    })
  return cached
}

/** للاختبارات ولإعادة القراءة بعد تغيير الإعدادات من اللوحة. */
export function invalidatePublicSettings(): void {
  cached = null
}

export function usePublicSettings(): {
  settings: PublicSettings
  loading: boolean
} {
  const [settings, setSettings] = useState<PublicSettings>(FALLBACK)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    void loadPublicSettings().then((value) => {
      if (cancelled) return
      setSettings(value)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return { settings, loading }
}

/**
 * حالة بوّابة واحدة جاهزة للتصيير: `open` للعرض، و`loading` كي تصيّر الصفحة
 * فراغاً بدل وميض، و`note` الرسالة المخصّصة إن كتبها الأدمن.
 */
export function useRegistrationGate(gate: RegistrationGate): {
  open: boolean
  loading: boolean
  note: string
} {
  const { settings, loading } = usePublicSettings()
  return {
    open: settings[gate.openKey] as boolean,
    loading,
    note: (settings[gate.noteKey] as string).trim(),
  }
}
