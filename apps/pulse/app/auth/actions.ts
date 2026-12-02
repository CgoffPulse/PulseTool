'use server';

import { redirect } from 'next/navigation';
import { ALLOWED_EMAIL_DOMAIN, supabaseFromCookies } from '@/lib/session';

export async function signInWithGoogle() {
  const supabase = await supabaseFromCookies();
  if (!supabase) redirect('/sign-in?error=unconfigured');

  const { headers } = await import('next/headers');
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  const proto = h.get('x-forwarded-proto') ?? (host?.startsWith('localhost') ? 'http' : 'https');
  // Supabase only redirects to URLs on its allow list, so a forged host cannot
  // send the code anywhere else.
  const origin = `${proto}://${host}`;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${origin}/auth/callback`,
      // Google shows only Pulse workspace accounts; the callback still checks.
      queryParams: { hd: ALLOWED_EMAIL_DOMAIN, prompt: 'select_account' },
    },
  });
  if (error || !data.url) redirect('/sign-in?error=oauth');
  redirect(data.url);
}

/**
 * Ends the Supabase session. The caller then loads `/sign-in` with a full
 * page navigation: a server-action `redirect()` is a soft navigation, which
 * keeps the root layout (and so the internal top bar) on screen.
 */
export async function signOut(): Promise<void> {
  const supabase = await supabaseFromCookies();
  if (supabase) await supabase.auth.signOut();
}
