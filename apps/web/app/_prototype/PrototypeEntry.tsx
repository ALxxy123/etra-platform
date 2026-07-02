'use client'

import dynamic from 'next/dynamic'

const PrototypeClient = dynamic(() => import('./PrototypeClient'), {
  ssr: false,
  loading: () => (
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
  ),
})

export function PrototypeEntry() {
  return <PrototypeClient />
}
