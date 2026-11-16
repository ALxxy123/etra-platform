import { AmbassadorCenter } from './ambassadorCenter'

/**
 * لوحة السفير لحساب بدور «سفير». كل مسار قسمٌ من `AmbassadorCenter` نفسه
 * الذي يراه الطالب أو المرشد المقبول سفيراً — شاشة واحدة لا نسختان تفترقان.
 *
 * البيانات من `/ambassadors/dashboard` و`/ambassadors/sales`
 * و`/ambassadors/monthly-earnings` و`/ambassadors/earnings` (سجل الصرف)،
 * والإحالات القديمة للاشتراكات باقية في `/ambassadors/referrals` للتاريخ.
 */

export function AmbassadorHome() {
  return <AmbassadorCenter section="overview" />
}

export function AmbassadorLinks() {
  return <AmbassadorCenter section="links" />
}

export function AmbassadorEarnings() {
  return <AmbassadorCenter section="earnings" />
}

export function AmbassadorProfile() {
  return <AmbassadorCenter section="settings" />
}

export function AmbassadorDiscount() {
  return <AmbassadorCenter section="discount" />
}

export function AmbassadorCommunityPage() {
  return <AmbassadorCenter section="community" />
}

export function AmbassadorContactPage() {
  return <AmbassadorCenter section="contact" />
}

/** الطالب والمرشد: كل الأقسام في صفحة واحدة بتبويبات، أو طلب الانضمام. */
export function MemberAmbassador() {
  return <AmbassadorCenter tabs />
}
