'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createCampaignCalendar } from '@/lib/social/actions';

export function NewCampaignForm({ clientId, clientSlug, clientName }: { clientId: string; clientSlug: string; clientName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [anchor, setAnchor] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    setMessage(null);
    startTransition(async () => {
      const out = await createCampaignCalendar({
        client_id: clientId,
        client_slug: clientSlug,
        name,
        range_start: start,
        range_end: end,
        anchor_date: anchor,
      });
      if (!out.ok) {
        setMessage(out.reason);
        return;
      }
      router.push(`/clients/${clientSlug}/campaigns/${out.month_id}/planning`);
    });
  };

  const field = 'mt-1 w-full rounded-md border border-cream-dk bg-white px-3 py-2 text-sm text-charcoal';
  const label = 'block text-[10px] font-semibold uppercase tracking-eyebrow text-charcoal/55';

  return (
    <div className="rounded-lg border border-stone-200 bg-cream-lt px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-charcoal">{clientName}</span>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="text-sm text-green-deep underline underline-offset-2 hover:text-green-mid"
        >
          New campaign calendar
        </button>
      </div>
      {open ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={`${label} sm:col-span-2`}>
            Name
            <input value={name} onChange={e => setName(e.target.value)} className={field} placeholder="Grand Opening" />
          </label>
          <label className={label}>
            Starts
            <input type="date" value={start} onChange={e => setStart(e.target.value)} className={field} />
          </label>
          <label className={label}>
            Ends
            <input type="date" value={end} onChange={e => setEnd(e.target.value)} className={field} />
          </label>
          <label className={label}>
            Anchor date (opening day)
            <input type="date" value={anchor} onChange={e => setAnchor(e.target.value)} className={field} />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={submit}
              disabled={pending}
              className="rounded-md bg-green-deep px-4 py-2 text-xs uppercase tracking-label text-cream transition-colors duration-fast hover:bg-charcoal disabled:opacity-40"
            >
              {pending ? 'Creating' : 'Create campaign'}
            </button>
          </div>
          {message ? <p className="text-xs font-semibold text-bad sm:col-span-2">{message}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
