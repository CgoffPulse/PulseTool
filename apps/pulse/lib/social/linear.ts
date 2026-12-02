// Linear owns work status. This module only comments on the matching issue, and
// a Linear failure must never block or undo the Pulse side action. It is
// deliberately NOT a 'use server' module: it is imported by the public verdict
// action, and the public review page must reach only that one action module.

import { q } from '@/lib/db';
import type { Verdict } from './types';

const ENDPOINT = 'https://api.linear.app/graphql';
const TIMEOUT_MS = 5000;

type Result = { ok: true } | { ok: false; reason: string };

function chicago(d: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  })
    .format(d)
    .replace(/[  ]/g, ' ');
}

export function sentComment(input: {
  clientName: string;
  calendarLabel: string;
  contactName: string | null;
  reviewUrl: string;
  mintedBy: string;
  mintedAt: Date;
}): string {
  return [
    `Calendar sent for client review: ${input.calendarLabel}`,
    '',
    `Client: ${input.clientName}`,
    `Sent to: ${input.contactName ?? 'the client contact'}`,
    `Sent by: ${input.mintedBy}`,
    `Sent: ${chicago(input.mintedAt)}`,
    `Review link: ${input.reviewUrl}`,
  ].join('\n');
}

/** Same comment minus the link, for a retry: only the hash is stored, so the URL is gone. */
export function sentCommentWithoutUrl(input: {
  clientName: string;
  calendarLabel: string;
  contactName: string | null;
  mintedBy: string;
  mintedAt: Date;
}): string {
  return [
    `Calendar sent for client review: ${input.calendarLabel}`,
    '',
    `Client: ${input.clientName}`,
    `Sent by: ${input.mintedBy}`,
    `Sent: ${chicago(input.mintedAt)}`,
    `The review link was sent to ${input.contactName ?? 'the client contact'}.`,
  ].join('\n');
}

export function verdictComment(input: {
  clientName: string;
  calendarLabel: string;
  verdict: Verdict;
  responderName: string;
  note: string | null;
  respondedAt: Date;
}): string {
  const head =
    input.verdict === 'approved'
      ? `${input.clientName} approved the calendar: ${input.calendarLabel}`
      : `${input.clientName} requested changes to the calendar: ${input.calendarLabel}`;
  const lines = [
    head,
    '',
    `Answered by: ${input.responderName}`,
    `Answered: ${chicago(input.respondedAt)}`,
    '',
  ];
  if (input.note && input.note.trim()) {
    lines.push('Note:', ...input.note.split(/\r?\n/).map((l) => `> ${l}`));
  } else {
    lines.push('No note was left.');
  }
  return lines.join('\n');
}

class LinearFailure extends Error {}

async function gql<T>(key: string, query: string, variables: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      // A personal API key goes in as the bare key. OAuth tokens use Bearer.
      headers: { 'Content-Type': 'application/json', Authorization: key },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new LinearFailure('Linear did not answer within 5 seconds.');
    }
    throw new LinearFailure('Could not reach Linear.');
  }
  if (!res.ok) throw new LinearFailure(`Linear returned HTTP ${res.status}.`);
  let body: { data?: T; errors?: Array<{ message?: string }> };
  try {
    body = await res.json();
  } catch {
    throw new LinearFailure('Linear sent a reply that could not be read.');
  }
  if (body.errors?.length) {
    throw new LinearFailure(`Linear returned an error: ${body.errors[0]?.message ?? 'unknown'}`);
  }
  if (!body.data) throw new LinearFailure('Linear sent an empty reply.');
  return body.data;
}

const MONTHLY = /^([A-Za-z]+) \d{4}$/;
const CAMPAIGN_DATES = /,\s+[A-Za-z]{3} \d{1,2}(?:, \d{4})? to [A-Za-z]{3} \d{1,2}, \d{4}$/;

/** The word an issue title must contain: the month name, or the campaign name. */
function matchTerm(calendarLabel: string): string {
  const m = MONTHLY.exec(calendarLabel);
  if (m) return m[1].toLowerCase();
  return calendarLabel.replace(CAMPAIGN_DATES, '').trim().toLowerCase();
}

export async function postLinearComment(input: {
  clientName: string;
  calendarLabel: string;
  body: string;
}): Promise<Result> {
  const key = process.env.LINEAR_API_KEY?.trim();
  if (!key) return { ok: false, reason: 'LINEAR_API_KEY is not set.' };
  try {
    const teams = await gql<{ teams: { nodes: Array<{ id: string; name: string }> } }>(
      key,
      `query Team($name: String!) {
         teams(filter: { name: { eqIgnoreCase: $name } }, first: 10) { nodes { id name } }
       }`,
      { name: input.clientName },
    );
    const wanted = input.clientName.trim().toLowerCase();
    const team = teams.teams.nodes.find((t) => t.name.trim().toLowerCase() === wanted);
    if (!team) return { ok: false, reason: `No Linear team is named "${input.clientName}".` };

    const issues = await gql<{ issues: { nodes: Array<{ id: string; title: string; updatedAt: string }> } }>(
      key,
      `query Issues($filter: IssueFilter) {
         issues(filter: $filter, first: 100) { nodes { id title updatedAt } }
       }`,
      {
        filter: {
          team: { id: { eq: team.id } },
          state: { type: { nin: ['completed', 'canceled'] } },
        },
      },
    );
    const term = matchTerm(input.calendarLabel);
    const match = issues.issues.nodes
      .filter((i) => {
        const t = i.title.toLowerCase();
        return t.includes('approval') && t.includes(term);
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    if (!match) {
      return {
        ok: false,
        reason: `No open approval issue for ${input.calendarLabel} in the ${input.clientName} Linear team.`,
      };
    }

    const created = await gql<{ commentCreate: { success: boolean } }>(
      key,
      `mutation Comment($input: CommentCreateInput!) {
         commentCreate(input: $input) { success }
       }`,
      { input: { issueId: match.id, body: input.body } },
    );
    if (!created.commentCreate?.success) return { ok: false, reason: 'Linear did not create the comment.' };
    return { ok: true };
  } catch (err) {
    if (err instanceof LinearFailure) return { ok: false, reason: err.message };
    return { ok: false, reason: 'Linear could not be reached.' };
  }
}

/**
 * Post, then record the outcome on the calendar: the reason on failure, cleared
 * on success. Call only after the Pulse side change has committed. Never throws.
 */
export async function commentAndRecord(
  monthId: string,
  input: { clientName: string; calendarLabel: string; body: string },
): Promise<Result> {
  let result: Result;
  try {
    result = await postLinearComment(input);
  } catch {
    result = { ok: false, reason: 'Linear could not be reached.' };
  }
  try {
    await q('update public.months set linear_warning = $2 where id = $1', [
      monthId,
      result.ok ? null : result.reason,
    ]);
  } catch (err) {
    console.error('linear warning not saved:', err instanceof Error ? err.message : 'unknown error');
  }
  return result;
}
