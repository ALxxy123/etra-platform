type CertificateSocket = {
  on(event: string, listener: () => void): unknown
  off(event: string, listener: () => void): unknown
  disconnect(): unknown
}

/** Keep connection ownership scoped to the certificate page and reconcile missed events after reconnect. */
export function subscribeToCertificateReady(socket: CertificateSocket, refresh: () => void): () => void {
  socket.on('certificate:ready', refresh)
  socket.on('connect', refresh)
  return () => {
    socket.off('certificate:ready', refresh)
    socket.off('connect', refresh)
    socket.disconnect()
  }
}
