'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Check, Copy } from 'lucide-react';
import type { CalendarState } from '@/lib/social/review';
import type { ClientContact } from '@/lib/social/types';
import {
  createClientContact,
  retryLinearComment,
  revokeReviewLink,
  sendForReview,
} from '@/lib/social/review-actions';
import { cn } from '@/lib/social/utils';
import { formatDisplayDate } from '@/lib/social/format-date';
import { sendByLabel } from '@/lib/social/send-by';
import {
  LINK_ONCE_MESSAGE,
  RESEND_HINT,
  revokePrompt,
  revokedMessage,
} from '@/lib/social/send-copy';

const STATE_LABEL: Record<CalendarState, string> = {
  draft: 'Draft',
  sent_for_review: 'With the client',
  approved: 'Approved',
  changes_requested: 'Changes requested',
};

function contactLabel(c: ClientContact): string {
  const name = c.name?.trim();
  if (name && c.email) return `${name} (${c.email})`;
  return name || c.email || 'Unnamed contact';
}

export function SendForReview({
  monthId,
  clientId,
  clientSlug,
  monthSlug,
  state,
  refusal,
  contacts: initialContacts,
  activeLinkId,
  activeLinkExpires,
  activeLinkExpired,
  activeLinkContactId,
  activeLinkContactName = null,
  sentLine = null,
  sameMaker,
  linearWarning,
  sendBy = null,
  sendLate = false,
}: {
  monthId: string;
  clientId: string;
  clientSlug: string;
  monthSlug: string;
  state: CalendarState;
  /** Why sending is not possible right now, or null when it is. */
  refusal: string | null;
  contacts: ClientContact[];
  /** The newest non revoked link, when the client has not answered it yet. */
  activeLinkId: string | null;
  activeLinkExpires: string | null;
  /** The active link is unanswered and past its expiry. */
  activeLinkExpired: boolean;
  /** Who the active link was sent to, so a resend goes to the same person. */
  activeLinkContactId: string | null;
  /** That contact's name, for the revoke question. */
  activeLinkContactName?: string | null;
  /** "Sent to Ana Lopez on Dec 3, 2026." plus the answer once there is one. */
  sentLine?: string | null;
  /** The signed in person is also the one who built the calendar. */
  sameMaker: boolean;
  /** Why the last Linear comment failed, or null when it did not. */
  linearWarning: string | null;
  /** yyyy-mm-dd this calendar should go to the client by, while it is not with them; null for none. */
  sendBy?: string | null;
  /** Today in Chicago is past `sendBy`. */
  sendLate?: boolean;
}) {
  const [contacts, setContacts] = useState(initialContacts);
  const [contactId, setContactId] = useState(initialContacts[0]?.id ?? '');
  const [adding, setAdding] = useState(initialContacts.length === 0);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmingRevoke, setConfirmingRevoke] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const cancelRevokeRef = useRef<HTMLButtonElement>(null);

  // The question is inline, not modal: put focus on its safe answer.
  useEffect(() => {
    if (confirmingRevoke) cancelRevokeRef.current?.focus();
  }, [confirmingRevoke]);

  // "Link revoked" is news, not a status: it goes after a short while.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(t);
  }, [notice]);

  const addContact = () => {
    setMessage(null);
    startTransition(async () => {
      try {
        const res = await createClientContact({
          client_id: clientId,
          name: newName,
          email: newEmail,
        });
        if (!res.ok) {
          setMessage(res.reason);
          return;
        }
        const c = res.contact;
        setContacts(prev => [...prev, c]);
        setContactId(c.id);
        setNewName('');
        setNewEmail('');
        setAdding(false);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Could not add that contact.');
      }
    });
  };

  const send = () => {
    setMessage(null);
    setNotice(null);
    setCopied(false);
    startTransition(async () => {
      try {
        const res = await sendForReview({
          month_id: monthId,
          client_user_id: contactId,
          client_slug: clientSlug,
          month_slug: monthSlug,
        });
        if (res.ok) setReviewUrl(res.reviewUrl);
        else setMessage(res.reason);
      } catch {
        setMessage('Could not send this calendar for review. Nothing was changed.');
      }
    });
  };

  const revoke = () => {
    if (!activeLinkId) return;
    setMessage(null);
    setNotice(null);
    setConfirmingRevoke(false);
    startTransition(async () => {
      try {
        const res = await revokeReviewLink({
          link_id: activeLinkId,
          month_id: monthId,
          client_slug: clientSlug,
          month_slug: monthSlug,
        });
        if (res.ok) {
          setReviewUrl(null);
          setNotice(revokedMessage(res.state));
        } else setMessage(res.reason);
      } catch {
        setMessage('Could not revoke that link.');
      }
    });
  };

  const revokeAndResend = () => {
    if (!activeLinkId) return;
    const sendTo = activeLinkContactId ?? contactId;
    setMessage(null);
    setNotice(null);
    setCopied(false);
    startTransition(async () => {
      try {
        const revoked = await revokeReviewLink({
          link_id: activeLinkId,
          month_id: monthId,
          client_slug: clientSlug,
          month_slug: monthSlug,
        });
        if (!revoked.ok) {
          setMessage(revoked.reason);
          return;
        }
        const sent = await sendForReview({
          month_id: monthId,
          client_user_id: sendTo,
          client_slug: clientSlug,
          month_slug: monthSlug,
        });
        if (sent.ok) setReviewUrl(sent.reviewUrl);
        else setMessage(`The old link was revoked, but the new one was not sent. ${sent.reason}`);
      } catch {
        setMessage('Could not send this calendar for review. Check its state and try again.');
      }
    });
  };

  const retry = () => {
    setMessage(null);
    startTransition(async () => {
      try {
        await retryLinearComment({ month_id: monthId, client_slug: clientSlug, month_slug: monthSlug });
      } catch {
        setMessage('Could not retry the Linear comment.');
      }
    });
  };

  const copy = async () => {
    if (!reviewUrl) return;
    try {
      await navigator.clipboard.writeText(reviewUrl);
      setCopied(true);
    } catch {
      setMessage('Copy failed. Select the link and copy it by hand.');
    }
  };

  const field =
    'rounded-md border border-cream-dk bg-white px-2.5 py-1.5 text-sm text-charcoal focus:border-green-mid focus:outline-none';
  const primary =
    'rounded-md bg-green-deep px-3.5 py-1.5 text-sm font-semibold text-cream transition-colors duration-fast hover:bg-green-mid disabled:cursor-not-allowed disabled:opacity-50';
  const secondary =
    'rounded-md border border-cream-dk bg-white px-3 py-1.5 text-sm text-green-deep transition-colors duration-fast hover:bg-cream-lt disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <section
      aria-label="Client review"
      className="mb-6 rounded-2xl border border-cream-dk/60 bg-white p-5 shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-green-deep">Client review</h2>
        <span className="rounded-full bg-cream-lt px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-label text-green-deep ring-1 ring-cream-dk">
          {STATE_LABEL[state]}
        </span>
      </div>

      {sameMaker ? (
        <p className="mt-3 rounded-md border border-amber-mid/40 bg-amber-light/30 px-3 py-2 text-sm text-amber-deep">
          You built this calendar and you are the one sending it. Consider asking someone else to send it.
        </p>
      ) : null}

      {sendBy && (state === 'draft' || state === 'changes_requested') && !reviewUrl ? (
        sendLate ? (
          <p className="mt-3 rounded-md border border-amber-mid/40 bg-amber-light/30 px-3 py-2 text-sm font-semibold text-amber-deep">
            Send to the client by {sendByLabel(sendBy)}. This calendar is late.
          </p>
        ) : (
          <p className="mt-3 text-sm text-charcoal">Send to the client by {sendByLabel(sendBy)}.</p>
        )
      ) : null}

      {refusal && !reviewUrl && !activeLinkExpired ? (
        <p className="mt-3 text-sm text-charcoal/70">{refusal}</p>
      ) : null}

      {state === 'sent_for_review' && activeLinkId && activeLinkExpired && !reviewUrl ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-charcoal/70">
          <span>
            This link expired
            {activeLinkExpires ? ` on ${formatDisplayDate(activeLinkExpires)}` : ''}.
          </span>
          <button type="button" onClick={revokeAndResend} disabled={pending} className={primary}>
            Revoke and send again
          </button>
        </div>
      ) : null}

      {sentLine && !reviewUrl ? <p className="mt-3 text-sm text-charcoal">{sentLine}</p> : null}

      {state === 'sent_for_review' && activeLinkId && !activeLinkExpired ? (
        <div className="mt-3 space-y-3 text-sm text-charcoal/70">
          <div className="flex flex-wrap items-center gap-3">
            {activeLinkExpires ? (
              <span>Link expires {formatDisplayDate(activeLinkExpires)}.</span>
            ) : null}
            {!confirmingRevoke ? (
              <button
                type="button"
                onClick={() => setConfirmingRevoke(true)}
                disabled={pending}
                className={secondary}
              >
                Revoke link
              </button>
            ) : null}
          </div>
          {confirmingRevoke ? (
            <div
              role="group"
              aria-label="Revoke the review link"
              className="flex flex-wrap items-center gap-3 rounded-md border border-amber-mid/40 bg-amber-light/30 px-3 py-2 text-amber-deep"
            >
              <span>{revokePrompt(activeLinkContactName ?? 'the client contact')}</span>
              <button
                ref={cancelRevokeRef}
                type="button"
                onClick={() => setConfirmingRevoke(false)}
                className={secondary}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={revoke}
                disabled={pending}
                className="rounded-md bg-bad px-3.5 py-1.5 text-sm font-semibold text-white transition-colors duration-fast hover:bg-rust-300 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Revoke
              </button>
            </div>
          ) : null}
          {!reviewUrl ? (
            <div className="flex flex-wrap items-center gap-3">
              <span>{RESEND_HINT}</span>
              <button type="button" onClick={revokeAndResend} disabled={pending} className={secondary}>
                Resend
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {!refusal && !reviewUrl ? (
        <div className="mt-4 space-y-3">
          {contacts.length > 0 ? (
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs uppercase tracking-eyebrow text-charcoal/55">
                Client contact
                <select
                  value={contactId}
                  onChange={e => setContactId(e.target.value)}
                  className={cn(field, 'min-w-[16rem] normal-case tracking-normal')}
                >
                  {contacts.map(c => (
                    <option key={c.id} value={c.id}>
                      {contactLabel(c)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={send}
                disabled={pending || !contactId}
                className={primary}
              >
                Send for review
              </button>
              {!adding ? (
                <button type="button" onClick={() => setAdding(true)} className={secondary}>
                  Add contact
                </button>
              ) : null}
            </div>
          ) : null}

          {adding ? (
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs uppercase tracking-eyebrow text-charcoal/55">
                Name
                <input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  className={cn(field, 'normal-case tracking-normal')}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs uppercase tracking-eyebrow text-charcoal/55">
                Email (optional)
                <input
                  type="email"
                  value={newEmail}
                  onChange={e => setNewEmail(e.target.value)}
                  className={cn(field, 'normal-case tracking-normal')}
                />
              </label>
              <button
                type="button"
                onClick={addContact}
                disabled={pending || !newName.trim()}
                className={primary}
              >
                Save contact
              </button>
              {contacts.length > 0 ? (
                <button type="button" onClick={() => setAdding(false)} className={secondary}>
                  Cancel
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {reviewUrl ? (
        <div className="mt-4 space-y-2">
          <p className="text-sm font-semibold text-green-deep">Review link ready</p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              readOnly
              value={reviewUrl}
              aria-label="Review link"
              onFocus={e => e.currentTarget.select()}
              className={cn(field, 'min-w-[20rem] flex-1 font-mono text-xs')}
            />
            <button type="button" onClick={copy} className={cn(secondary, 'inline-flex items-center gap-1.5')}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <a
              href={reviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={secondary}
            >
              Open
            </a>
            <button type="button" onClick={() => setReviewUrl(null)} className={secondary}>
              Done
            </button>
          </div>
          <p className="text-sm font-semibold text-amber-deep">{LINK_ONCE_MESSAGE}</p>
          <p className="text-sm text-charcoal/70">Pulse delivers this link. The tool sends nothing to the client.</p>
        </div>
      ) : null}

      {linearWarning ? (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-amber-mid/40 bg-amber-light/30 px-3 py-2 text-sm text-amber-deep"
        >
          <span>The Linear comment was not posted: {linearWarning} Linear is unchanged.</span>
          <button type="button" onClick={retry} disabled={pending} className={secondary}>
            Retry
          </button>
        </div>
      ) : null}

      {notice ? (
        <p role="status" className="mt-3 text-sm font-semibold text-green-deep">
          {notice}
        </p>
      ) : null}

      {message ? (
        <p role="alert" className="mt-3 text-sm text-rust-300">
          {message}
        </p>
      ) : null}
    </section>
  );
}
