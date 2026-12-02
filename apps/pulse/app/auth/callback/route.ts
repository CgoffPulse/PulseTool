import { NextResponse } from 'next/server';
import { isAllowedEmail, supabaseFromCookies } from '@/lib/session';

export const dynamic = 'force-dynamic';

function plainPage(status: number, title: string, body: string) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4ede4;color:#2a2a28;font-family:system-ui,sans-serif"><main style="max-width:28rem;padding:2rem;text-align:center"><h1 style="font-size:1.25rem;color:#27452b">${title}</h1><p style="line-height:1.5">${body}</p><p><a href="/sign-in" style="color:#27452b">Back to sign in</a></p></main></body></html>`;
  return new NextResponse(html, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** Google OAuth lands here: exchange the code, then admit only Pulse addresses. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const supabase = await supabaseFromCookies();

  if (!code || !supabase) {
    return plainPage(400, 'Sign in did not finish', 'The sign in link was incomplete. Please try again.');
  }

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return plainPage(400, 'Sign in did not finish', 'Google sign in could not be completed. Please try again.');
  }

  if (!isAllowedEmail(data.user.email)) {
    await supabase.auth.signOut();
    return plainPage(
      403,
      'This account cannot use Pulse',
      'Pulse is for Pulse Community Agency staff. Sign in with your pulsecommunityagency.com Google account.'
    );
  }

  return NextResponse.redirect(new URL('/', url.origin));
}
