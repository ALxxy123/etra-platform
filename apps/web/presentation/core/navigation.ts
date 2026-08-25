export type NavigationResult = {
  index: number
  handled: boolean
}

export function getNextIndex(currentIndex: number, totalSlides: number) {
  return Math.min(currentIndex + 1, Math.max(totalSlides - 1, 0))
}

export function getPreviousIndex(currentIndex: number) {
  return Math.max(currentIndex - 1, 0)
}

export function getIndexForKey(
  key: string,
  currentIndex: number,
  totalSlides: number,
): NavigationResult {
  switch (key) {
    case 'ArrowRight':
    case ' ':
      return { index: getNextIndex(currentIndex, totalSlides), handled: true }
    case 'ArrowLeft':
      return { index: getPreviousIndex(currentIndex), handled: true }
    case 'Home':
      return { index: 0, handled: true }
    case 'End':
      return { index: Math.max(totalSlides - 1, 0), handled: true }
    default:
      return { index: currentIndex, handled: false }
  }
}

export function formatSlideNumber(value: number) {
  return String(value).padStart(2, '0')
}
