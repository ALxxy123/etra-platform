/**
 * رحلة الطالب في الرئيسية — منطق نقيّ يُختبر بلا متصفّح.
 *
 * كل مرحلة تُحسب من بيانات الخادم وحدها (التسجيلات، التسليمات، الشهادات)؛
 * لا مرحلة «منجزة» لم يقع ما يثبتها.
 */

export type JourneyFacts = {
  enrolled: number
  started: boolean
  submitted: number
  graded: number
  certificates: number
}

export type JourneyStepState = 'done' | 'current' | 'upcoming'

export type JourneyStep = {
  key: 'enroll' | 'learn' | 'submit' | 'review' | 'certify'
  label: string
  hint: string
  href: string
  state: JourneyStepState
}

export function learningJourney(facts: JourneyFacts): JourneyStep[] {
  const reached = [
    facts.enrolled > 0,
    facts.started,
    facts.submitted > 0,
    facts.graded > 0,
    facts.certificates > 0,
  ]
  const steps: Omit<JourneyStep, 'state'>[] = [
    { key: 'enroll', label: 'التسجيل', hint: 'انضممت إلى معسكر', href: '/student/bootcamps' },
    { key: 'learn', label: 'التعلّم', hint: 'بدأت الدروس أو الجلسات', href: '/student/progress-map' },
    { key: 'submit', label: 'التسليم', hint: 'أرسلت واجباً أو مشروعاً', href: '/student/assignments' },
    { key: 'review', label: 'التقييم', hint: 'قيّم المرشد عملك', href: '/student/portfolio' },
    { key: 'certify', label: 'الشهادة', hint: 'حصلت على شهادة إتمام', href: '/student/certificates' },
  ]
  // المرحلة الحالية: أول ما لم يتحقق بعد. وإن تحقق كلّه فالرحلة مكتملة.
  const current = reached.indexOf(false)
  return steps.map((step, index) => ({
    ...step,
    state: reached[index] ? 'done' : index === current ? 'current' : 'upcoming',
  }))
}

/** «٣ من ٥» — كم مرحلة قطعها الطالب. */
export function journeyDoneCount(steps: JourneyStep[]): number {
  return steps.filter((step) => step.state === 'done').length
}

/** تحية بحسب الوقت في الرياض — لمسة شخصية بلا ادّعاء. */
export function greetingFor(now: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Asia/Riyadh',
    }).format(now),
  )
  return hour >= 5 && hour < 12 ? 'صباح الخير' : 'مساء الخير'
}
