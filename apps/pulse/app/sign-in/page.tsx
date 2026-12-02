import { BrandMark } from '@/components/brand-mark';
import { signInWithGoogle } from '@/app/auth/actions';

export const metadata = { title: 'Sign in · Pulse' };

const ERRORS: Record<string, string> = {
  oauth: 'Google sign in could not start. Please try again.',
  unconfigured: 'Sign in is not configured on this server.',
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const message = error ? ERRORS[error] : undefined;

  return (
    <main className="flex min-h-screen items-center justify-center bg-cream-lt px-6">
      <div className="w-full max-w-sm text-center">
        <div className="mb-6 flex justify-center">
          <BrandMark size={40} tone="cream" />
        </div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-green-deep">
          Pulse <span className="italic-amber font-display">Command</span>
        </h1>
        <p className="mt-2 text-sm text-charcoal/70">
          Sign in with your Pulse Community Agency Google account.
        </p>
        {message && (
          <p role="alert" className="mt-4 rounded-md bg-cream px-3 py-2 text-sm text-charcoal">
            {message}
          </p>
        )}
        <form action={signInWithGoogle} className="mt-8">
          <button
            type="submit"
            className="w-full rounded-md bg-green-deep px-4 py-3 text-sm font-medium text-cream transition-colors duration-150 hover:bg-green-bark"
          >
            Sign in with Google
          </button>
        </form>
      </div>
    </main>
  );
}
