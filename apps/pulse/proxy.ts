import { NextResponse, type NextRequest } from 'next/server';
import {
  PUBLIC_HEADER,
  devAuthEmail,
  isAllowedEmail,
  isPublicPath,
  supabaseSessionClient,
} from '@/lib/session';

/**
 * Gate every page and API route behind a Pulse (Google Workspace) session,
 * except the public paths in `lib/session.ts`.
 *
 * Public paths continue with `x-pulse-public: 1` on the request, which the
 * root `Shell` reads to render the page bare. On every other path the proxy
 * deletes that header, so a client cannot send it to skip the shell.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPath(pathname)) {
    const headers = new Headers(request.headers);
    headers.set(PUBLIC_HEADER, '1');
    return NextResponse.next({ request: { headers } });
  }

  // Refreshed session cookies, written back on the response below.
  const refreshed: Array<{
    name: string;
    value: string;
    options?: Parameters<NextResponse['cookies']['set']>[2];
  }> = [];

  let email: string | null = null;
  const supabase = supabaseSessionClient({
    getAll: () => request.cookies.getAll(),
    setAll: cookiesToSet => {
      for (const c of cookiesToSet) {
        request.cookies.set(c.name, c.value);
        refreshed.push(c);
      }
    },
  });
  if (supabase) {
    try {
      const { data } = await supabase.auth.getUser();
      email = data.user?.email ?? null;
    } catch {
      email = null;
    }
  }

  const allowed =
    isAllowedEmail(email) || devAuthEmail(process.env, request.headers.get('host')) !== null;

  if (!allowed) {
    const url = request.nextUrl.clone();
    url.pathname = '/sign-in';
    url.search = '';
    const res = NextResponse.redirect(url);
    for (const c of refreshed) res.cookies.set(c.name, c.value, c.options);
    return res;
  }

  const headers = new Headers(request.headers);
  headers.delete(PUBLIC_HEADER);
  const res = NextResponse.next({ request: { headers } });
  for (const c of refreshed) res.cookies.set(c.name, c.value, c.options);
  return res;
}

export const config = {
  matcher: [
    /*
     * Everything, including /api, except Next's static chunks and image
     * optimizer and the exact files in public/. No broad prefix or
     * file-extension exclusion: /brand/missing.png or a dynamic segment such
     * as /clients/x.png must still pass through the proxy.
     */
    '/((?!_next/static/|_next/image|favicon\\.ico$|brand/pulse-mark\\.png$).*)',
  ],
};
