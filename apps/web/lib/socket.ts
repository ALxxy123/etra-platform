import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000';

/** ينشئ (أو يعيد) اتصال Socket.io مصادَق عليه بالتوكن */
export function getSocket(accessToken: string): Socket {
  if (socket?.connected) return socket;
  socket = io(WS_URL, {
    transports: ['websocket'],
    auth: { token: accessToken },
    autoConnect: true,
  });
  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
}
