'use client'

import { Presentation } from '../../../components/presentation/Presentation'
import { day01Slides } from '../../../presentation/day01/registry'

export function PresentationEntry() {
  return <Presentation slides={day01Slides} />
}
