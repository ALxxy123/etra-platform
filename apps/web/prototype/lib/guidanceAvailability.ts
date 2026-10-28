import { useEffect, useState } from 'react'
import { backendGet } from './backendClient'
import { ETRA_AUTH_CHANGED, readBackendAccessToken } from './cartStorage'

// Deduplicate concurrent requests for one identity; never cache settled grants.
let pending: { token: string | null; request: Promise<boolean> } | null = null
export function fetchGuidanceAvailability(): Promise<boolean> {
  const token = readBackendAccessToken()
  if (pending?.token === token) return pending.request
  const request = backendGet<{ available?: boolean }>('/guidance-availability', false)
    .then(body => body?.available === true)
    .catch(() => false)
    .finally(() => { if (pending?.request === request) pending = null })
  pending = { token, request }
  return request
}

export type GuidanceAvailabilityState = 'checking' | 'on' | 'off'
export function useGuidanceAvailabilityState(): GuidanceAvailabilityState {
  const [state, setState] = useState<GuidanceAvailabilityState>('checking')
  useEffect(() => {
    let alive = true
    let generation = 0
    const refresh = () => {
      const current = ++generation
      const identity = readBackendAccessToken()
      void fetchGuidanceAvailability().then(value => {
        if (alive && current === generation && identity === readBackendAccessToken()) setState(value ? 'on' : 'off')
      })
    }
    refresh()
    const changeIdentity = () => { setState('checking'); refresh() }
    window.addEventListener(ETRA_AUTH_CHANGED, changeIdentity)
    window.addEventListener('focus', refresh)
    const interval = window.setInterval(refresh, 60_000)
    return () => {
      alive = false
      window.removeEventListener(ETRA_AUTH_CHANGED, changeIdentity)
      window.removeEventListener('focus', refresh)
      window.clearInterval(interval)
    }
  }, [])
  return state
}

export function useGuidanceAvailability(): boolean {
  return useGuidanceAvailabilityState() === 'on'
}
