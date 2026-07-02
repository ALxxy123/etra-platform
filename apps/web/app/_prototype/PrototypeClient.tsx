'use client'

import { useEffect, useState } from 'react'
import App from '../../prototype/App'
import { hydratePrototypeFromBackend } from '../../prototype/lib/backendData'
import { restoreEtraSession } from '../../prototype/lib/cartStorage'

export default function PrototypeClient() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    restoreEtraSession()
    hydratePrototypeFromBackend()
      .catch(() => {
        // Keep the original UI shell available even when the backend has no public content yet.
      })
      .finally(() => {
        if (!cancelled) {
          setReady(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  if (!ready) {
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'var(--bg-page)',
          color: 'var(--text-secondary)',
          fontFamily: 'var(--font-ui)',
        }}
      >
        جاري تحميل إترا...
      </main>
    )
  }

  return <App />
}
