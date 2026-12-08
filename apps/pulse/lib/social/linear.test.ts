import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ q: vi.fn(async () => []) }));
vi.mock('@/lib/db', () => db);

import { commentAndRecord, postLinearComment, sentComment, verdictComment } from './linear';

const SENT = {
  clientName: 'Michelle Brock',
  calendarLabel: 'December 2026',
  contactName: 'Michelle',
  reviewUrl: 'https://pulse.example.com/review/TOKENTOKEN',
  mintedBy: 'sam@pulsecommunityagency.com',
  mintedAt: new Date('2026-12-03T22:12:00Z'),
};
const VERDICT = {
  clientName: 'Michelle Brock',
  calendarLabel: 'December 2026',
  verdict: 'changes_requested' as const,
  responderName: 'Michelle',
  note: 'Swap the 12th post.\nMove the reel earlier.',
  respondedAt: new Date('2026-12-03T22:12:00Z'),
};
const NO_DASH = /[–—]/;

describe('sentComment', () => {
  it('names the client, the calendar, the contact and who sent it', () => {
    const s = sentComment(SENT);
    expect(s).toContain('Michelle Brock');
    expect(s).toContain('December 2026');
    expect(s).toContain('Michelle');
    expect(s).toContain('sam@pulsecommunityagency.com');
  });
  it('formats the timestamp in America/Chicago', () => {
    expect(sentComment(SENT)).toContain('Dec 3, 2026, 4:12 PM CST');
    expect(sentComment({ ...SENT, mintedAt: new Date('2026-07-03T22:12:00Z') })).toContain('Jul 3, 2026, 5:12 PM CDT');
  });
  it('includes the review url', () => {
    expect(sentComment(SENT)).toContain(SENT.reviewUrl);
  });
  it('copes with no contact name', () => {
    expect(sentComment({ ...SENT, contactName: null })).toContain('the client contact');
  });
  it('has no em or en dashes', () => {
    expect(NO_DASH.test(sentComment(SENT))).toBe(false);
  });
});

describe('verdictComment', () => {
  it('states an approval with the responder and timestamp', () => {
    const s = verdictComment({ ...VERDICT, verdict: 'approved', note: null });
    expect(s).toContain('approved');
    expect(s).toContain('Michelle');
    expect(s).toContain('Dec 3, 2026, 4:12 PM CST');
  });
  it('states changes requested and quotes the note verbatim', () => {
    const s = verdictComment(VERDICT);
    expect(s).toContain('requested changes');
    expect(s).toContain('> Swap the 12th post.');
    expect(s).toContain('> Move the reel earlier.');
  });
  it('says no note was left when note is null', () => {
    expect(verdictComment({ ...VERDICT, note: null })).toContain('No note was left.');
  });
  it('has no em or en dashes', () => {
    expect(NO_DASH.test(verdictComment(VERDICT))).toBe(false);
    expect(NO_DASH.test(verdictComment({ ...VERDICT, verdict: 'approved', note: null }))).toBe(false);
  });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
const TEAMS = { data: { teams: { nodes: [{ id: 'team1', name: 'michelle brock' }, { id: 'team2', name: 'Michelle Brock Realty' }] } } };
const issuesOf = (nodes: object[]) => ({ data: { issues: { nodes } } });
const OK_COMMENT = { data: { commentCreate: { success: true } } };
const INPUT = { clientName: 'Michelle Brock', calendarLabel: 'December 2026', body: 'hello' };

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('LINEAR_API_KEY', 'lin_api_test');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('postLinearComment', () => {
  it('returns the reason and makes no request when the key is unset', async () => {
    vi.stubEnv('LINEAR_API_KEY', '');
    expect(await postLinearComment(INPUT)).toEqual({ ok: false, reason: 'LINEAR_API_KEY is not set.' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('finds the team, the newest open approval issue and comments on it', async () => {
    fetchMock
      .mockResolvedValueOnce(json(TEAMS))
      .mockResolvedValueOnce(
        json(
          issuesOf([
            { id: 'old', title: 'Client approval: Michelle\'s December calendar', updatedAt: '2026-12-01T00:00:00Z' },
            { id: 'new', title: 'December calendar approval', updatedAt: '2026-12-02T00:00:00Z' },
            { id: 'nope', title: 'December shoot', updatedAt: '2026-12-05T00:00:00Z' },
            { id: 'nov', title: 'November approval', updatedAt: '2026-12-06T00:00:00Z' },
          ]),
        ),
      )
      .mockResolvedValueOnce(json(OK_COMMENT));
    expect(await postLinearComment(INPUT)).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.linear.app/graphql');
    expect(init.headers.Authorization).toBe('lin_api_test');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const teamVars = JSON.parse(init.body).variables;
    expect(teamVars).toEqual({ name: 'Michelle Brock' });
    const issueVars = JSON.parse(fetchMock.mock.calls[1][1].body).variables;
    expect(issueVars.filter.team.id.eq).toBe('team1');
    expect(issueVars.filter.state.type.nin).toEqual(['completed', 'canceled']);
    const mutation = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(mutation.variables.input).toEqual({ issueId: 'new', body: 'hello' });
    expect(mutation.query).toContain('commentCreate');
    for (const [, i] of fetchMock.mock.calls) {
      expect(JSON.parse(i.body).query).not.toContain('Michelle');
    }
  });

  it('matches a campaign by its name', async () => {
    fetchMock
      .mockResolvedValueOnce(json(TEAMS))
      .mockResolvedValueOnce(
        json(issuesOf([
          { id: 'c1', title: 'Spring Push approval', updatedAt: '2026-03-01T00:00:00Z' },
          { id: 'd1', title: 'December approval', updatedAt: '2026-12-01T00:00:00Z' },
        ])),
      )
      .mockResolvedValueOnce(json(OK_COMMENT));
    const r = await postLinearComment({ ...INPUT, calendarLabel: 'Spring Push, Mar 1 to Mar 31, 2026' });
    expect(r).toEqual({ ok: true });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).variables.input.issueId).toBe('c1');
  });

  it('fails on an HTTP 401 without leaking the key', async () => {
    fetchMock.mockResolvedValueOnce(json({ errors: [{ message: 'bad key lin_api_test' }] }, 401));
    const r = await postLinearComment(INPUT);
    expect(r).toEqual({ ok: false, reason: 'Linear returned HTTP 401.' });
  });

  it('fails when no team has the client name', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { teams: { nodes: [{ id: 't', name: 'Other' }] } } }));
    const r = await postLinearComment(INPUT);
    expect(r).toEqual({ ok: false, reason: 'No Linear team is named "Michelle Brock".' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails and creates nothing when no issue matches', async () => {
    fetchMock
      .mockResolvedValueOnce(json(TEAMS))
      .mockResolvedValueOnce(json(issuesOf([{ id: 'x', title: 'December shoot', updatedAt: '2026-12-01T00:00:00Z' }])));
    const r = await postLinearComment(INPUT);
    expect(r).toEqual({ ok: false, reason: 'No open approval issue for December 2026 in the Michelle Brock Linear team.' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails on GraphQL errors', async () => {
    fetchMock.mockResolvedValueOnce(json({ errors: [{ message: 'Argument Validation Error' }] }));
    const r = await postLinearComment(INPUT);
    expect(r).toEqual({ ok: false, reason: 'Linear returned an error: Argument Validation Error' });
  });

  it('fails when the comment is not created', async () => {
    fetchMock
      .mockResolvedValueOnce(json(TEAMS))
      .mockResolvedValueOnce(json(issuesOf([{ id: 'a', title: 'December approval', updatedAt: '2026-12-01T00:00:00Z' }])))
      .mockResolvedValueOnce(json({ data: { commentCreate: { success: false } } }));
    expect(await postLinearComment(INPUT)).toEqual({ ok: false, reason: 'Linear did not create the comment.' });
  });

  it('fails on a network error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed lin_api_test'));
    expect(await postLinearComment(INPUT)).toEqual({ ok: false, reason: 'Could not reach Linear.' });
  });

  it('fails on a timeout', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    expect(await postLinearComment(INPUT)).toEqual({ ok: false, reason: 'Linear did not answer within 5 seconds.' });
  });
});

describe('postLinearComment issue matching', () => {
  /** Run one match against `titles` (newest last) and return the issue commented on, or the refusal. */
  async function pick(calendarLabel: string, titles: string[]) {
    fetchMock
      .mockResolvedValueOnce(json(TEAMS))
      .mockResolvedValueOnce(
        json(issuesOf(titles.map((title, i) => ({ id: `i${i}`, title, updatedAt: new Date(Date.UTC(2026, 10, i + 1)).toISOString() })))),
      )
      .mockResolvedValueOnce(json(OK_COMMENT));
    const r = await postLinearComment({ ...INPUT, calendarLabel });
    if (!r.ok) return r;
    return JSON.parse(fetchMock.mock.calls[2][1].body).variables.input.issueId as string;
  }

  it('prefers a title with the calendar year over a newer one with no year', async () => {
    expect(await pick('December 2026', ['December 2026 approval', 'December approval'])).toBe('i0');
  });

  it('falls back to a title with no year when none has the calendar year', async () => {
    expect(await pick('December 2026', ['December approval', 'December 2025 approval'])).toBe('i0');
  });

  it('never picks a title with a different year', async () => {
    expect(await pick('December 2026', ['December 2025 approval', 'December 2027 approval'])).toEqual({
      ok: false,
      reason: 'No open approval issue for December 2026 in the Michelle Brock Linear team.',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('takes the year range of a campaign that crosses into a new year', async () => {
    const label = 'Winter Push, Dec 20, 2026 to Jan 5, 2027';
    expect(await pick(label, ['Winter Push 2027 approval', 'Winter Push 2025 approval'])).toBe('i0');
  });

  it('counts a year written into the campaign name', async () => {
    expect(await pick('Holiday 2025 Recap, Jan 2 to Jan 9, 2026', ['Holiday 2025 Recap approval'])).toBe('i0');
  });

  it('matches the month on word boundaries: May is not maybe', async () => {
    expect(await pick('May 2026', ['May approval', 'Maybe approval'])).toBe('i0');
  });

  it('refuses when only a longer word contains the month', async () => {
    expect(await pick('May 2026', ['Maybe approval', 'Mayhem approval'])).toEqual({
      ok: false,
      reason: 'No open approval issue for May 2026 in the Michelle Brock Linear team.',
    });
  });

  it('matches a campaign name on word boundaries too', async () => {
    expect(await pick('Push, Mar 1 to Mar 31, 2026', ['Push approval', 'Pushover approval'])).toBe('i0');
  });

  it('refuses with a reason and makes no request when the label has no month or campaign name', async () => {
    for (const label of ['', '   ', ', Mar 1 to Mar 31, 2026']) {
      fetchMock.mockReset();
      expect(await postLinearComment({ ...INPUT, calendarLabel: label })).toEqual({
        ok: false,
        reason: 'This calendar has no month or campaign name to match a Linear issue on.',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });
});

describe('commentAndRecord', () => {
  beforeEach(() => {
    db.q.mockReset();
    db.q.mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('clears the warning on success', async () => {
    fetchMock
      .mockResolvedValueOnce(json(TEAMS))
      .mockResolvedValueOnce(json(issuesOf([{ id: 'a', title: 'December approval', updatedAt: '2026-12-01T00:00:00Z' }])))
      .mockResolvedValueOnce(json(OK_COMMENT));
    expect(await commentAndRecord('m1', INPUT)).toEqual({ ok: true });
    expect(db.q).toHaveBeenCalledWith(expect.stringMatching(/linear_warning = \$2/), ['m1', null]);
  });

  it('writes the reason on failure', async () => {
    vi.stubEnv('LINEAR_API_KEY', '');
    expect(await commentAndRecord('m1', INPUT)).toEqual({ ok: false, reason: 'LINEAR_API_KEY is not set.' });
    expect(db.q).toHaveBeenCalledWith(expect.any(String), ['m1', 'LINEAR_API_KEY is not set.']);
  });

  it('never throws, even when posting and recording both fail', async () => {
    fetchMock.mockRejectedValueOnce(new Error('x'));
    db.q.mockRejectedValue(new Error('db down'));
    await expect(commentAndRecord('m1', INPUT)).resolves.toEqual({ ok: false, reason: 'Could not reach Linear.' });
    expect(JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls)).toContain('db down');
  });
});
