import type { PresentationSlide } from '../../components/presentation/Presentation'
import { slideManifest } from './slides'
import {
  Slide01Cover,
  Slide02Goal,
  Slide03Question,
  Slide04IdeaVsProduct,
  Slide05Project,
} from './slides/Chapter01'
import { Slide06Problem, Slide07Exercise, Slide08TargetUser, Slide09Value } from './slides/Chapter02'
import {
  Slide10Mvp,
  Slide11MvpMeaning,
  Slide12Scope,
  Slide13Priorities,
  Slide14EtraMvpRule,
} from './slides/Chapter03'
import {
  Slide15AiAdvisor,
  Slide16PromptStructure,
  Slide17Prd,
  Slide18PrdStructure,
} from './slides/Chapter04'
import { Slide19UserFlow, Slide20Pages, Slide21Data } from './slides/Chapter05'
import {
  Slide22AcceptanceCriteria,
  Slide23TaskBreakdown,
  Slide24Pitch,
  Slide25Deliverables,
} from './slides/Chapter06'
import { Slide26Checklist, Slide27Homework, Slide28Closing } from './slides/Chapter07'

const initialComponents = [
  Slide01Cover,
  Slide02Goal,
  Slide03Question,
  Slide04IdeaVsProduct,
  Slide05Project,
  Slide06Problem,
  Slide07Exercise,
  Slide08TargetUser,
  Slide09Value,
  Slide10Mvp,
  Slide11MvpMeaning,
  Slide12Scope,
  Slide13Priorities,
  Slide14EtraMvpRule,
  Slide15AiAdvisor,
  Slide16PromptStructure,
  Slide17Prd,
  Slide18PrdStructure,
  Slide19UserFlow,
  Slide20Pages,
  Slide21Data,
  Slide22AcceptanceCriteria,
  Slide23TaskBreakdown,
  Slide24Pitch,
  Slide25Deliverables,
  Slide26Checklist,
  Slide27Homework,
  Slide28Closing,
]

function PendingSlide({ number, title }: { number: number; title: string }) {
  return (
    <div className="etra-pending-slide">
      <span>{String(number).padStart(2, '0')}</span>
      <h1>{title}</h1>
    </div>
  )
}

export const day01Slides: PresentationSlide[] = slideManifest.map((entry, index) => ({
  number: entry.number,
  title: entry.title,
  component:
    initialComponents[index] ??
    function PendingSlideComponent() {
      return <PendingSlide number={entry.number} title={entry.title} />
    },
}))
