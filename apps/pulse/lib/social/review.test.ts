import { afterEach, describe, expect, it } from 'vitest';
import {
  campaignRangeText,
  buildSnapshot,
  calendarLabel,
  calendarState,
  canSendForReview,
  isAddedAfterReview,
} from './review';
import type {
  CalendarSnapshot,
  MonthRow,
  Post,
  PostPlatform,
  ReviewLink,
  ReviewVerdict,
} from './types';

const MONTH: MonthRow = {
  id: 'm1',
  client_id: 'c1',
  month: '2026-12-01',
  cadence_override: null,
  status: 'draft',
  kind: 'monthly',
  name: null,
  range_start: null,
  range_end: null,
  anchor_date: null,
  sent_at: null,
  built_by: null,
  review_due_day: 20,
  linear_warning: null,
} as MonthRow;

const CAMPAIGN: MonthRow = {
  ...MONTH,
  id: 'm2',
  month: '2027-01-01',
  kind: 'campaign',
  name: 'Grand Opening',
  range_start: '2027-01-05',
  range_end: '2027-02-13',
  anchor_date: '2027-01-05',
};

function post(over: Partial<Post> = {}): Post {
  return {
    id: 'p1',
    month_id: 'm1',
    post_date: '2026-12-03',
    post_time: '10:00',
    platform: 'instagram',
    pillar: null,
    content_type: 'reel',
    description: 'Caption one',
    shoot_id: null,
    status: 'planned',
    asset_ready: false,
    asset_url: null,
    owner_person_id: null,
    sort_index: 0,
    ...over,
  } as Post;
}

function snapshotOf(postIds: string[]): CalendarSnapshot {
  return {
    calendar_kind: 'monthly',
    label: 'December 2026',
    taken_at: '2026-12-01T00:00:00.000Z',
    posts: postIds.map((id) => ({
      post_id: id,
      post_date: '2026-12-03',
      post_time: null,
      platforms: [],
      content_type: 'reel',
      caption: null,
      asset_refs: [],
    })),
  };
}

function link(postIds: string[]): ReviewLink {
  return {
    id: 'l1',
    client_user_id: 'u1',
    artifact_id: 'a1',
    snapshot: snapshotOf(postIds),
    minted_by: 'x',
    built_by: null,
    expires_at: '2027-01-01T00:00:00.000Z',
    consumed_at: null,
    revoked_at: null,
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

function verdict(v: ReviewVerdict['verdict']): ReviewVerdict {
  return {
    id: 'v1',
    portal_token_id: 'l1',
    verdict: v,
    responder_name: 'Client',
    note: null,
    responded_at: '2026-12-02T00:00:00.000Z',
  };
}

describe('calendarState', () => {
  it('is draft with no link', () => {
    expect(calendarState(null, null)).toBe('draft');
  });
  it('is sent_for_review with a link and no verdict', () => {
    expect(calendarState(link(['p1']), null)).toBe('sent_for_review');
  });
  it('is approved when the verdict is approved', () => {
    expect(calendarState(link(['p1']), verdict('approved'))).toBe('approved');
  });
  it('is changes_requested when the verdict is changes_requested', () => {
    expect(calendarState(link(['p1']), verdict('changes_requested'))).toBe('changes_requested');
  });
});

describe('canSendForReview', () => {
  it('refuses an empty calendar', () => {
    expect(canSendForReview([], 'draft')).toEqual({ ok: false, reason: 'This calendar has no posts yet.' });
  });
  it('refuses while a sent link is still waiting on the client', () => {
    expect(canSendForReview([post()], 'sent_for_review')).toEqual({
      ok: false,
      reason: 'This calendar is already with the client.',
    });
  });
  it('refuses an approved calendar', () => {
    expect(canSendForReview([post()], 'approved')).toEqual({
      ok: false,
      reason: 'This calendar is already approved.',
    });
  });
  it('allows a draft with posts', () => {
    expect(canSendForReview([post()], 'draft')).toEqual({ ok: true });
  });
  it('allows a resend after changes_requested', () => {
    expect(canSendForReview([post()], 'changes_requested')).toEqual({ ok: true });
  });
  it('uses no em or en dashes in any reason', () => {
    const reasons = [
      canSendForReview([], 'draft'),
      canSendForReview([post()], 'sent_for_review'),
      canSendForReview([post()], 'approved'),
    ];
    for (const r of reasons) {
      expect(r.ok).toBe(false);
      expect(r.ok === false && /[–—]/.test(r.reason)).toBe(false);
    }
  });
});

describe('buildSnapshot', () => {
  const takenAt = new Date('2026-12-01T15:30:00.000Z');

  it('captures each post with its platforms, caption and asset refs', () => {
    const platforms: PostPlatform[] = [
      { id: 'pp1', post_id: 'p1', platform: 'instagram', posted_at: null },
      { id: 'pp2', post_id: 'p1', platform: 'tiktok', posted_at: null },
      { id: 'pp3', post_id: 'other', platform: 'facebook', posted_at: null },
    ];
    const snap = buildSnapshot(MONTH, [post()], platforms, { p1: ['a.jpg', 'b.jpg'] }, takenAt);
    expect(snap.calendar_kind).toBe('monthly');
    expect(snap.label).toBe('December 2026');
    expect(snap.posts).toEqual([
      {
        post_id: 'p1',
        post_date: '2026-12-03',
        post_time: '10:00',
        platforms: ['instagram', 'tiktok'],
        content_type: 'reel',
        caption: 'Caption one',
        asset_refs: ['a.jpg', 'b.jpg'],
      },
    ]);
  });

  it('gives a post with no asset entry an empty asset_refs list', () => {
    const snap = buildSnapshot(MONTH, [post()], [], {}, takenAt);
    expect(snap.posts[0].asset_refs).toEqual([]);
    expect(snap.posts[0].platforms).toEqual([]);
  });

  it('takes taken_at from the argument, never the clock', () => {
    const snap = buildSnapshot(MONTH, [post()], [], {}, takenAt);
    expect(snap.taken_at).toBe('2026-12-01T15:30:00.000Z');
  });

  it('orders posts by post_date then sort_index', () => {
    const posts = [
      post({ id: 'c', post_date: '2026-12-05', sort_index: 0 }),
      post({ id: 'b', post_date: '2026-12-03', sort_index: 2 }),
      post({ id: 'a', post_date: '2026-12-03', sort_index: 1 }),
    ];
    const snap = buildSnapshot(MONTH, posts, [], {}, takenAt);
    expect(snap.posts.map((p) => p.post_id)).toEqual(['a', 'b', 'c']);
    expect(posts.map((p) => p.id)).toEqual(['c', 'b', 'a']);
  });
});

describe('calendarLabel', () => {
  const originalTz = process.env.TZ;
  afterEach(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('labels a monthly calendar as month name and year, e.g. December 2026', () => {
    expect(calendarLabel(MONTH)).toBe('December 2026');
  });
  it('labels a campaign calendar as its name and US date range, e.g. Grand Opening, Jan 5 to Feb 13, 2027', () => {
    expect(calendarLabel(CAMPAIGN)).toBe('Grand Opening, Jan 5 to Feb 13, 2027');
  });
  it('shows the year on both ends when a campaign crosses a year boundary', () => {
    const row = { ...CAMPAIGN, name: 'Holiday Push', range_start: '2026-12-20', range_end: '2027-01-10' };
    expect(calendarLabel(row)).toBe('Holiday Push, Dec 20, 2026 to Jan 10, 2027');
  });
  it('does not shift a day under a US timezone', () => {
    process.env.TZ = 'America/Los_Angeles';
    expect(calendarLabel(MONTH)).toBe('December 2026');
    expect(calendarLabel(CAMPAIGN)).toBe('Grand Opening, Jan 5 to Feb 13, 2027');
  });
});

describe('isAddedAfterReview', () => {
  it('is true for a post missing from the snapshot', () => {
    expect(isAddedAfterReview(post({ id: 'new' }), link(['p1']))).toBe(true);
  });
  it('is false for a post in the snapshot', () => {
    expect(isAddedAfterReview(post({ id: 'p1' }), link(['p1']))).toBe(false);
  });
  it('is false with no link', () => {
    expect(isAddedAfterReview(post(), null)).toBe(false);
  });
});

describe('campaignRangeText', () => {
  it('shows the year once inside one year', () => {
    expect(campaignRangeText('2027-01-12', '2027-02-08')).toBe('Jan 12 to Feb 8, 2027');
  });
  it('shows both years across two', () => {
    expect(campaignRangeText('2026-12-20', '2027-01-10')).toBe('Dec 20, 2026 to Jan 10, 2027');
  });
});
