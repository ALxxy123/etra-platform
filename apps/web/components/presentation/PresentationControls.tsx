import {
  ArrowLeft,
  ArrowRight,
  EyeOff,
  Maximize2,
  Minimize2,
  Printer,
} from 'lucide-react'
import { formatSlideNumber } from '../../presentation/core/navigation'

type PresentationControlsProps = {
  current: number
  total: number
  visible: boolean
  isFullscreen: boolean
  onPrevious: () => void
  onNext: () => void
  onFullscreen: () => void
  onPrint: () => void
  onHide: () => void
}

export function PresentationControls({
  current,
  total,
  visible,
  isFullscreen,
  onPrevious,
  onNext,
  onFullscreen,
  onPrint,
  onHide,
}: PresentationControlsProps) {
  return (
    <nav
      className={`etra-controls ${visible ? 'is-visible' : ''}`}
      aria-label="أدوات العرض"
    >
      <button type="button" onClick={onPrevious} aria-label="الشريحة السابقة">
        <ArrowLeft aria-hidden="true" />
      </button>
      <div className="etra-controls__progress" aria-label={`الشريحة ${current} من ${total}`}>
        <span>{formatSlideNumber(current)}</span>
        <span className="etra-controls__divider">/</span>
        <span>{formatSlideNumber(total)}</span>
      </div>
      <button type="button" onClick={onNext} aria-label="الشريحة التالية">
        <ArrowRight aria-hidden="true" />
      </button>
      <span className="etra-controls__separator" aria-hidden="true" />
      <button type="button" onClick={onPrint} aria-label="تحميل العرض بصيغة PDF">
        <Printer aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onFullscreen}
        aria-label={isFullscreen ? 'الخروج من وضع ملء الشاشة' : 'عرض بملء الشاشة'}
      >
        {isFullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
      </button>
      <button type="button" onClick={onHide} aria-label="إخفاء أدوات العرض">
        <EyeOff aria-hidden="true" />
      </button>
    </nav>
  )
}
