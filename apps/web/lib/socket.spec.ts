import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ token: '', userId: 'user-a', refresh: vi.fn() }))
const io = vi.hoisted(() => vi.fn())
vi.mock('socket.io-client', () => ({ io }))
vi.mock('../prototype/lib/backendClient', () => ({ API_URL: 'https://etra.test/api', tryRefreshSession: state.refresh }))
vi.mock('../prototype/lib/cartStorage', () => ({ ETRA_AUTH_CHANGED: 'auth-changed', readBackendAccessToken: () => state.token || null, readBackendUser: () => state.userId ? { id: state.userId } : null }))

function jwt(exp: number) { return `header.${btoa(JSON.stringify({ exp }))}.signature` }
function fakeSocket() {
  const handlers = new Map<string, (...args: string[]) => void>()
  return {
    auth: {} as { token?: string }, connected: false,
    on: vi.fn((event: string, handler: (...args: string[]) => void) => handlers.set(event, handler)),
    off: vi.fn((event: string) => handlers.delete(event)),
    disconnect: vi.fn(() => handlers.get('disconnect')?.('io client disconnect')),
    connect: vi.fn(),
    emitServerDisconnect: () => handlers.get('disconnect')?.('io server disconnect'),
  }
}

beforeEach(() => {
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { origin: 'https://etra.test' } }))
  state.userId = 'user-a'
  state.token = jwt(Date.now() / 1000 - 10)
  state.refresh.mockReset()
  io.mockReset()
})
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

describe('authenticated socket refresh', () => {
  it('refreshes an expired server-disconnected socket with the new token', async () => {
    const client = fakeSocket()
    io.mockReturnValue(client)
    state.refresh.mockImplementation(async () => {
      state.token = jwt(Date.now() / 1000 + 900)
      window.dispatchEvent(new Event('auth-changed'))
      return true
    })
    const { createAuthenticatedSocket } = await import('./socket')
    const connection = createAuthenticatedSocket(state.token)
    client.emitServerDisconnect()
    await vi.waitFor(() => expect(client.connect).toHaveBeenCalledTimes(2))
    expect(state.refresh).toHaveBeenCalledOnce()
    expect(client.auth).toEqual({ token: state.token })
    connection.stop()
  })

  it('does not loop on a revoked account or a failed refresh', async () => {
    const client = fakeSocket()
    io.mockReturnValue(client)
    const { createAuthenticatedSocket } = await import('./socket')
    state.token = jwt(Date.now() / 1000 + 900)
    const connection = createAuthenticatedSocket(state.token)
    client.emitServerDisconnect()
    expect(state.refresh).not.toHaveBeenCalled()
    state.token = jwt(Date.now() / 1000 - 10)
    window.dispatchEvent(new Event('auth-changed'))
    state.refresh.mockResolvedValue(false)
    client.emitServerDisconnect()
    await vi.waitFor(() => expect(state.refresh).toHaveBeenCalledOnce())
    expect(client.connect).toHaveBeenCalledTimes(2)
    connection.stop()
  })

  it.each(['logout', 'account switch', 'unmount'])('never reconnects the previous socket after %s during refresh', async (action) => {
    const client = fakeSocket()
    io.mockReturnValue(client)
    let finish!: (value: boolean) => void
    state.refresh.mockReturnValue(new Promise<boolean>((resolve) => { finish = resolve }))
    const { createAuthenticatedSocket } = await import('./socket')
    const connection = createAuthenticatedSocket(state.token)
    client.emitServerDisconnect()
    if (action === 'unmount') connection.stop()
    else {
      state.token = action === 'logout' ? '' : jwt(Date.now() / 1000 + 900)
      state.userId = action === 'logout' ? '' : 'user-b'
      window.dispatchEvent(new Event('auth-changed'))
    }
    finish(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(client.connect).toHaveBeenCalledOnce()
    expect(client.disconnect).toHaveBeenCalled()
    connection.stop()
  })
})
