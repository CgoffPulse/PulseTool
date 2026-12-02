import { BrandMark } from '@/components/brand-mark';

export const NOT_ACTIVE_MESSAGE = 'This link is no longer active. Please reach out to Pulse.';
export const REVISED_MESSAGE = 'This calendar was revised. Pulse will send you the updated version.';

/** A review link that shows no calendar: unknown, revoked, expired or superseded. */
export function LinkStatusMessage({ message }: { message: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-cream-lt px-6">
      <div className="w-full max-w-sm text-center">
        <div className="mb-6 flex justify-center">
          <BrandMark size={40} tone="cream" />
        </div>
        <p className="font-display text-2xl font-bold leading-tight text-green-deep">{message}</p>
      </div>
    </main>
  );
}
