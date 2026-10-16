import { io, type Socket } from 'socket.io-client';
import { API_URL, tryRefreshSession } from '../prototype/lib/backendClient';
import { ETRA_AUTH_CHANGED, readBackendAccessToken, readBackendUser } from '../prototype/lib/cartStorage';

let socket: Socket | null = null;
let stopSharedSocket: (() => void) | null = null;

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? new URL(API_URL, typeof window === 'undefined' ? 'http://localhost:4000' : window.location.origin).origin;

function tokenExpired(token: string): boolean {
  try {
    const payload = token.split('.')[1];
    if (!payload) return false;
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    return typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now() + 30_000;
  } catch {
    return false;
  }
}

/** Refresh once after JWT expiry; revoked accounts and failed handshakes stay disconnected. */
export function createAuthenticatedSocket(accessToken: string, url = WS_URL): { socket: Socket; stop: () => void } {
  const client = io(url, { transports: ['websocket'], auth: { token: accessToken }, autoConnect: false, forceNew: true });
  const userId = readBackendUser()?.id;
  let currentToken = accessToken;
  let disposed = false;
  let refreshing = false;
  const stop = () => {
    disposed = true;
    window.removeEventListener(ETRA_AUTH_CHANGED, syncSession);
    client.off('disconnect', onDisconnect);
    client.disconnect();
  };
  const syncSession = () => {
    const next = readBackendAccessToken();
    if (!next || readBackendUser()?.id !== userId) { stop(); return; }
    if (next === currentToken) return;
    currentToken = next;
    client.auth = { token: next };
    client.disconnect();
    client.connect();
  };
  const onDisconnect = (reason: string) => {
    if (disposed || refreshing || reason !== 'io server disconnect' || !tokenExpired(currentToken)) return;
    if (readBackendAccessToken() !== currentToken || readBackendUser()?.id !== userId) { stop(); return; }
    refreshing = true;
    void tryRefreshSession().then((refreshed) => {
      if (!disposed && refreshed) syncSession();
    }).finally(() => { refreshing = false; });
  };
  client.on('disconnect', onDisconnect);
  window.addEventListener(ETRA_AUTH_CHANGED, syncSession);
  if (readBackendAccessToken() === currentToken) client.connect();
  else stop();
  return { socket: client, stop };
}

/** ينشئ (أو يعيد) اتصال Socket.io مصادَق عليه بالتوكن */
export function getSocket(accessToken: string): Socket {
  if (socket && readBackendAccessToken() === accessToken && (socket.auth as { token?: string }).token === accessToken) return socket;
  stopSharedSocket?.();
  const connection = createAuthenticatedSocket(accessToken);
  socket = connection.socket;
  stopSharedSocket = connection.stop;
  return socket;
}

export function disconnectSocket(): void {
  stopSharedSocket?.();
  stopSharedSocket = null;
  socket = null;
}
