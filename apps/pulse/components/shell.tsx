import { headers } from 'next/headers';
import { TopBar } from './top-bar';
import { HealthFooter } from './health-footer';
import { getApprovalsQueue } from '@/lib/command/queries';
import { PUBLIC_HEADER, currentUser } from '@/lib/session';

async function getPendingApprovalsCount(): Promise<number> {
  try {
    const q = await getApprovalsQueue();
    return Array.isArray(q) ? q.length : 0;
  } catch {
    return 0;
  }
}

export async function Shell({ children }: { children: React.ReactNode }) {
  // Public pages (client review, sign in) render bare: no top bar, no health
  // footer, and no internal queries. The proxy sets this header only on
  // public paths and strips it everywhere else.
  if ((await headers()).get(PUBLIC_HEADER) === '1') {
    return <>{children}</>;
  }

  const [pendingApprovals, user] = await Promise.all([
    getPendingApprovalsCount(),
    currentUser(),
  ]);
  return (
    <div className="min-h-screen bg-cream-lt">
      <TopBar pendingApprovals={pendingApprovals} userEmail={user?.email ?? null} />
      <main className="mx-auto w-full max-w-[1440px] px-6 pt-10 pb-20">{children}</main>
      <HealthFooter />
    </div>
  );
}
