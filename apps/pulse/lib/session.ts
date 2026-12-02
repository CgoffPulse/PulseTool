/**
 * Internal sign in for Pulse staff.
 *
 * Not to be confused with `lib/auth.ts`, which holds the cron bearer check.
 *
 * The pure helpers (`isAllowedEmail`, `isPublicPath`, `devAuthEmail`) are
 * shared by `proxy.ts`, which reads the session from the request, and by
 * `currentUser` / `requireUser` below, which read it through Next `cookies()`
 * in server components and server actions.
 */
import { createServerClient, type CookieMethodsServer } from '@supabase/ssr';

export const ALLOWED_EMAIL_DOMAIN = 'pulsecommunityagency.com';

/**
 * Paths reachable without a Pulse session. Each entry matches itself and
 * anything below it, on whole path segments only.
 *
 * - `/review`: the client review page (Task 8), gated by its own token.
 * - `/sign-in`, `/auth/callback`: the sign in flow.
 * - `/api/health`: health pings from sister apps.
 * - `/api/cron`, `/api/webhooks`: Vercel cron and GitHub / Vercel webhooks,
 *   each with its own bearer or signature check.
 * - `/api/llm/run`, `/api/llm/structured`: the Voice gateway, called
 *   server-to-server with a service bearer token (`verifyGatewayAuth`).
 */
export const PUBLIC_PATHS = [
  '/review',
  '/sign-in',
  '/auth/callback',
  '/api/health',
  '/api/cron',
  '/api/webhooks',
  '/api/llm/run',
  '/api/llm/structured',
] as const;

/**
 * Request header the proxy sets to `1` on public paths (and strips on every
 * other path), so the root `Shell` can render public pages bare.
 */
export const PUBLIC_HEADER = 'x-pulse-public';

export type SessionUser = { email: string; name: string };

export function isAllowedEmail(email: string | null | undefined): boolean {
  if (typeof email !== 'string') return false;
  const at = email.lastIndexOf('@');
  if (at <= 0) return false;
  return email.slice(at + 1).toLowerCase() === ALLOWED_EMAIL_DOMAIN;
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`));
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

function hostname(host: string): string {
  // Strip an optional `:port`. Hosts here are plain names or IPv4.
  const colon = host.lastIndexOf(':');
  return (colon === -1 ? host : host.slice(0, colon)).toLowerCase();
}

/**
 * Local-only sign in fallback. Google OAuth needs client credentials the
 * local Supabase stack lacks, so on a dev server at localhost a Pulse
 * address in `DEV_AUTH_EMAIL` stands in for a session. Null in production,
 * on any other host, or for a non Pulse address.
 */
export function devAuthEmail(
  env: { NODE_ENV?: string; DEV_AUTH_EMAIL?: string },
  host: string | null
): string | null {
  if (env.NODE_ENV === 'production') return null;
  const email = env.DEV_AUTH_EMAIL?.trim();
  if (!email || !isAllowedEmail(email)) return null;
  if (!host || !LOCAL_HOSTS.has(hostname(host))) return null;
  return email;
}

export function nameFromEmail(email: string): string {
  return email.slice(0, email.lastIndexOf('@'));
}

/** Supabase server client over a given cookie adapter, or null when unconfigured. */
export function supabaseSessionClient(cookies: CookieMethodsServer) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  return createServerClient(url, anon, { cookies });
}

/** Supabase server client bound to Next `cookies()`, for server code. */
export async function supabaseFromCookies() {
  const { cookies } = await import('next/headers');
  const store = await cookies();
  return supabaseSessionClient({
    getAll: () => store.getAll(),
    setAll: cookiesToSet => {
      try {
        for (const { name, value, options } of cookiesToSet) {
          store.set(name, value, options);
        }
      } catch {
        // Server components cannot set cookies; the proxy refreshes them.
      }
    },
  });
}

export async function currentUser(): Promise<SessionUser | null> {
  const supabase = await supabaseFromCookies();
  if (supabase) {
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (user) {
      if (!user.email || !isAllowedEmail(user.email)) return null;
      const meta = (user.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
      const name =
        (typeof meta.full_name === 'string' && meta.full_name) ||
        (typeof meta.name === 'string' && meta.name) ||
        nameFromEmail(user.email);
      return { email: user.email, name };
    }
  }

  const { headers } = await import('next/headers');
  const host = (await headers()).get('host');
  const dev = devAuthEmail(process.env, host);
  return dev ? { email: dev, name: nameFromEmail(dev) } : null;
}

/** For server actions: the signed in Pulse user, or throw. */
export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) throw new Error('Not signed in');
  return user;
}
