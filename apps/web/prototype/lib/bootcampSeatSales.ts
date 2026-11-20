import { useBackendResource } from './useBackendResource'

const unavailable = { enabled: false, directGift: false }

export function useBootcampSeatSales() {
  return useBackendResource({
    path: '/bootcamp-seat-orders/availability',
    initial: unavailable,
    auth: false,
    isEmpty: (value) => value.enabled !== true,
    errorMessage: 'تعذّر التحقق من إتاحة شراء المقاعد.',
  })
}

export function seatCheckoutPath(courseId: string, signedIn: boolean, team = false, directGift = false) {
  const mode = team ? '?quantity=2' : directGift ? '?gift=1' : '?gift=link'
  const destination = `/student/seat-orders/new/${encodeURIComponent(courseId)}${mode}`
  return signedIn ? destination : `/login?next=${encodeURIComponent(destination)}`
}
