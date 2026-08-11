export function shouldBypassSpaRewrite(pathname: string) {
  return (
    pathname === '/' ||
    pathname.startsWith('/api') ||
    pathname.startsWith('/payment/callback') ||
    pathname.startsWith('/presentation') ||
    pathname.startsWith('/_next') ||
    pathname.includes('.')
  )
}
