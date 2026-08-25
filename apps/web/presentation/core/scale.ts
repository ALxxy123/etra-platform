export const PRESENTATION_WIDTH = 1920
export const PRESENTATION_HEIGHT = 1080

export function calculatePresentationScale(
  viewportWidth: number,
  viewportHeight: number,
  outerPadding: number,
) {
  const availableWidth = Math.max(viewportWidth - outerPadding * 2, 0)
  const availableHeight = Math.max(viewportHeight - outerPadding * 2, 0)

  return Math.min(
    availableWidth / PRESENTATION_WIDTH,
    availableHeight / PRESENTATION_HEIGHT,
  )
}
