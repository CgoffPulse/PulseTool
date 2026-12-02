'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createCampaignCalendar } from '@/lib/social/actions';

export interface CampaignClientOption {
  id: string;
  slug: string;
  name: string;
}

/** One compact form for the whole page. The caller passes content clients only. */
export function NewCampaignForm({ clients }: { clients: CampaignClientOption[] }) {
  const router = useRouter();
  const [clientId, setClientId] = useState('');
  const [name, setName] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [anchor, setAnchor] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    setMessage(null);
    const client = clients.find(c => c.id === clientId);
    if (!client) {
      setMessage('Choose a client first.');
      return;
    }
    startTransition(async () => {
      const out = await createCampaignCalendar({
        client_id: client.id,
        client_slug: client.slug,
        name,
        range_start: start,
        range_end: end,
        anchor_date: anchor,
      });
      if (!out.ok) {
        setMessage(out.reason);
        return;
      }
      router.push(`/clients/${client.slug}/campaigns/${out.month_id}/planning`);
    });
  };

  const field = 'mt-1 w-full rounded-md border border-cream-dk bg-white px-3 py-2 text-sm text-charcoal';
  const label = 'block text-[10px] font-semibold uppercase tracking-eyebrow text-charcoal/55';

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        submit();
      }}
      className="rounded-lg border border-stone-200 bg-cream-lt px-4 py-3"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className={label}>
          Client
          <select value={clientId} onChange={e => setClientId(e.target.value)} className={field}>
            <option value="">Choose a client</option>
            {clients.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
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
            type="submit"
            disabled={pending}
            className="w-full rounded-md bg-green-deep px-4 py-2 text-xs uppercase tracking-label text-cream transition-colors duration-fast hover:bg-charcoal disabled:opacity-40"
          >
            {pending ? 'Creating' : 'Create campaign'}
          </button>
        </div>
      </div>
      {message ? <p className="mt-2 text-xs font-semibold text-bad">{message}</p> : null}
    </form>
  );
}
