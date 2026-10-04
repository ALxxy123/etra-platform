import { describe, expect, it, vi } from 'vitest'
import { subscribeToCertificateReady } from './certificateSocket'

describe('certificate ready subscription', () => {
  it('refreshes for issuance and reconnect, and removes both listeners before disconnecting', () => {
    const handlers = new Map<string, () => void>()
    const socket = { on: vi.fn((name: string, handler: () => void) => handlers.set(name, handler)), off: vi.fn((name: string) => handlers.delete(name)), disconnect: vi.fn() }
    const refresh = vi.fn()
    const stop = subscribeToCertificateReady(socket, refresh)
    handlers.get('certificate:ready')?.()
    handlers.get('connect')?.()
    expect(refresh).toHaveBeenCalledTimes(2)
    stop()
    expect(handlers.size).toBe(0)
    expect(socket.disconnect).toHaveBeenCalledOnce()
  })
})
