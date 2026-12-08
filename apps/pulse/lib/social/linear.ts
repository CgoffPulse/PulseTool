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

const MONTHLY = /^([A-Za-z]+) (\d{4})$/;
const CAMPAIGN_DATES = /,\s+[A-Za-z]{3} \d{1,2}(?:, \d{4})? to [A-Za-z]{3} \d{1,2}, \d{4}$/;
const YEAR = /(?<![\p{L}\p{N}])(?:19|20)\d{2}(?![\p{L}\p{N}])/gu;

interface MatchKey {
  /** The month name or the campaign name, lowercased with single spaces. */
  term: string;
  /** Every year the calendar covers; empty when the label names none. */
  years: Set<string>;
}

/** What an issue title must contain: the month or campaign name, and which years count. */
export function matchKey(calendarLabel: string): MatchKey {
  const label = calendarLabel.trim();
  const m = MONTHLY.exec(label);
  if (m) return { term: m[1].toLowerCase(), years: new Set([m[2]]) };
  const dates = CAMPAIGN_DATES.exec(label);
  const name = dates ? label.slice(0, dates.index) : label;
  return {
    term: name.replace(/\s+/g, ' ').trim().toLowerCase(),
    // The date range's years, plus any year written into the campaign name.
    years: new Set([...(dates?.[0].match(YEAR) ?? []), ...(name.match(YEAR) ?? [])]),
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * How well `title` fits: 2 when it names one of the calendar's years, 1 when it
 * names no year, 0 when it does not fit. The term must stand as whole words, so
 * "may" never matches "maybe", and a title naming any other year never fits.
 */
export function titleFit(title: string, key: MatchKey): 0 | 1 | 2 {
  const t = title.toLowerCase();
  if (!t.includes('approval')) return 0;
  const term = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(key.term)}(?![\\p{L}\\p{N}])`, 'u');
  if (!term.test(t)) return 0;
  const years = t.match(YEAR) ?? [];
  if (years.length === 0) return 1;
  return years.every((y) => key.years.has(y)) ? 2 : 0;
}

export async function postLinearComment(input: {
  clientName: string;
  calendarLabel: string;
  body: string;
}): Promise<Result> {
  const key = process.env.LINEAR_API_KEY?.trim();
  if (!key) return { ok: false, reason: 'LINEAR_API_KEY is not set.' };
  const wantedIssue = matchKey(input.calendarLabel);
  if (!wantedIssue.term) {
    return { ok: false, reason: 'This calendar has no month or campaign name to match a Linear issue on.' };
  }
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
    // Best fit first (the calendar's year, then no year), newest within a fit.
    const match = issues.issues.nodes
      .map((i) => ({ issue: i, fit: titleFit(i.title, wantedIssue) }))
      .filter((c) => c.fit > 0)
      .sort((a, b) => b.fit - a.fit || Date.parse(b.issue.updatedAt) - Date.parse(a.issue.updatedAt))[0]?.issue;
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
