import { NextResponse, type NextRequest } from 'next/server';
import { shouldBypassSpaRewrite } from './proxy-routes';

export function proxy(req: NextRequest): NextResponse {
  const { pathname } = req.nextUrl;

  if (shouldBypassSpaRewrite(pathname)) {
    return NextResponse.next();
  }

  const url = req.nextUrl.clone();
  url.pathname = '/';
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};
