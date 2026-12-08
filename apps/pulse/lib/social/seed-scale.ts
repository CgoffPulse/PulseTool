// Pure plan for the local scale seed (`scripts/seed-scale.ts`). No I/O here:
// ids and tokens come from the caller, so a test can run it deterministically.
import { addDays, addMonths, format, parseISO, startOfMonth } from 'date-fns';
import { PLATFORMS } from './platforms';
import { calendarLabel } from './review';
import { REVIEW_LINK_TTL_DAYS } from './tokens';
import type { CalendarKind, ContentType, MonthRow } from './types';

export const SCALE_CLIENT_COUNT = 15;
/** Monthly calendars per client: 18 past, the current month, 5 ahead. */
export const SCALE_PAST_MONTHS = 18;
export const SCALE_FUTURE_MONTHS = 5;
export const SCALE_MINTED_BY = 'scale-seed@pulsecommunityagency.com';

/** The seed marker: every scale client has this slug, so a rerun finds it. */
export function scaleSlug(n: number): string {
  return `scale-client-${String(n).padStart(2, '0')}`;
}

export function scaleName(n: number): string {
  return `Scale Client ${String(n).padStart(2, '0')}`;
}

/** True for an http(s) URL on 127.0.0.1 or localhost, so uploads stay local too. */
export function isLocalHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
}

/** mulberry32: small, seeded, good enough for test data. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CONTENT_TYPES: ContentType[] = ['reel', 'photo', 'carousel', 'story', 'video', 'graphic'];
const PILLARS = ['p1', 'p2', 'p3'] as const;
const TIMES = ['09:00', '11:30', '17:00', '19:30', null];
const TOPICS = [
  'Behind the counter',
  'Customer of the week',
  'New on the menu',
  'Weekend hours',
  'Meet the team',
  'Local event',
  'How it is made',
  'Throwback',
];

export interface PlanClient { id: string; name: string; slug: string }
export interface PlanContact { id: string; client_id: string; name: string; email: string }
export interface PlanMonth {
  id: string;
  client_id: string;
  month: string;
  kind: CalendarKind;
  name: string | null;
  range_start: string | null;
  range_end: string | null;
  anchor_date: string | null;
  status: 'draft' | 'sent';
  sent_at: string | null;
  built_by: string | null;
  label: string;
}
export interface PlanPost {
  id: string;
  month_id: string;
  post_date: string;
  post_time: string | null;
  pillar: string;
  content_type: ContentType;
  description: string;
  status: 'planned' | 'posted';
  sort_index: number;
  created_at: string;
}
export interface PlanPlatform { post_id: string; platform: string; posted_at: string | null; created_at: string }
export interface PlanAsset {
  post_id: string;
  content_type: ContentType;
  provider_ref: string;
  label: string;
  created_at: string;
  /** One file per calendar is uploaded for real so signing is exercised; the rest are missing objects. */
  real: 'image' | 'video' | null;
}
export interface PlanLink {
  id: string;
  client_user_id: string;
  token_hash: string;
  artifact_id: string;
  label: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  built_by: string | null;
}
export interface PlanVerdict {
  portal_token_id: string;
  verdict: 'approved' | 'changes_requested';
  responder_name: string;
  note: string | null;
  responded_at: string;
}
export interface ScalePlan {
  client: PlanClient;
  contacts: PlanContact[];
  months: PlanMonth[];
  posts: PlanPost[];
  platforms: PlanPlatform[];
  assets: PlanAsset[];
  links: PlanLink[];
  verdicts: PlanVerdict[];
}

export interface PlanInput {
  n: number;
  today: Date;
  uuid: () => string;
  /** Only the hash is kept. `scripts/seed-scale.ts --tokens-out` reissues tokens for active links. */
  mint: () => { token: string; tokenHash: string };
}

const iso = (d: Date) => format(d, 'yyyy-MM-dd');

function at(day: Date, hour: number): Date {
  const d = new Date(day);
  d.setHours(hour, 0, 0, 0);
  return d;
}

/**
 * One scale client: two contacts, 24 monthly calendars and two campaigns with
 * 18 to 24 posts each on 1 to 3 platforms, 1 to 3 assets per post, and review
 * links for every past calendar (approved or changes requested, some
 * superseded, some revoked). Odd clients have the current month out for review;
 * every third client has its running campaign out for review.
 */
export function planScaleClient({ n, today, uuid, mint }: PlanInput): ScalePlan {
  const rand = rng(n * 7919);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

  const client: PlanClient = { id: uuid(), name: scaleName(n), slug: scaleSlug(n) };
  const contacts: PlanContact[] = ['A', 'B'].map((x) => ({
    id: uuid(),
    client_id: client.id,
    name: `Scale Contact ${String(n).padStart(2, '0')}${x}`,
    email: `scale-${String(n).padStart(2, '0')}-${x.toLowerCase()}@example.test`,
  }));

  const day0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const thisMonth = startOfMonth(day0);
  const months: PlanMonth[] = [];
  const blank = { name: null, range_start: null, range_end: null, anchor_date: null };
  for (let off = -SCALE_PAST_MONTHS; off <= SCALE_FUTURE_MONTHS; off++) {
    const m = iso(addMonths(thisMonth, off));
    months.push({
      id: uuid(), client_id: client.id, month: m, kind: 'monthly', ...blank,
      status: 'draft', sent_at: null, built_by: null, label: '',
    });
  }
  const pastStart = addDays(addMonths(thisMonth, -5), 9);
  const runStart = addDays(day0, -5);
  for (const c of [
    { name: 'Spring Launch', start: pastStart, end: addDays(pastStart, 20), anchor: addDays(pastStart, 7) },
    { name: 'Holiday Push', start: runStart, end: addDays(runStart, 30), anchor: addDays(runStart, 15) },
  ]) {
    months.push({
      id: uuid(), client_id: client.id, month: iso(startOfMonth(c.start)), kind: 'campaign',
      name: c.name, range_start: iso(c.start), range_end: iso(c.end), anchor_date: iso(c.anchor),
      status: 'draft', sent_at: null, built_by: null, label: '',
    });
  }
  for (const m of months) m.label = calendarLabel(m as unknown as MonthRow);

  const posts: PlanPost[] = [];
  const platforms: PlanPlatform[] = [];
  const assets: PlanAsset[] = [];
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2024, 0, 1) + tick++ * 1000).toISOString();

  for (const m of months) {
    const first = m.kind === 'campaign' ? parseISO(m.range_start!) : parseISO(m.month);
    const last = m.kind === 'campaign' ? parseISO(m.range_end!) : addDays(addMonths(first, 1), -1);
    const span = Math.round((last.getTime() - first.getTime()) / 86_400_000);
    const count = int(18, 24);
    for (let k = 0; k < count; k++) {
      const date = addDays(first, Math.floor((k * (span + 1)) / count));
      const past = date < day0;
      const type = pick(CONTENT_TYPES);
      const post: PlanPost = {
        id: uuid(),
        month_id: m.id,
        post_date: iso(date),
        post_time: pick(TIMES),
        pillar: pick(PILLARS),
        content_type: type,
        description: `${pick(TOPICS)} (${client.name}, post ${k + 1})`,
        status: past ? 'posted' : 'planned',
        sort_index: k,
        created_at: stamp(),
      };
      posts.push(post);

      const shuffled = [...PLATFORMS].sort(() => rand() - 0.5).slice(0, int(1, 3));
      const partial = past && rand() < 0.1;
      shuffled.forEach((p, i) => {
        platforms.push({
          post_id: post.id,
          platform: p,
          posted_at: past && (!partial || i === 0) ? at(date, 12).toISOString() : null,
          created_at: stamp(),
        });
      });

      const assetCount = int(1, 3);
      for (let a = 0; a < assetCount; a++) {
        const video = type === 'reel' || type === 'video' ? rand() < 0.8 : rand() < 0.1;
        const real = k === 0 && a === 0 ? (video ? 'video' : 'image') : null;
        const name = video ? 'scale-clip.mp4' : 'scale-photo.jpg';
        assets.push({
          post_id: post.id,
          content_type: video ? 'video' : 'photo',
          provider_ref: `${client.slug}/${m.id}/${post.id}/${uuid()}-${name}`,
          label: real ? (video ? 'Sample video' : 'Sample photo') : video ? 'Scale clip' : 'Scale photo',
          created_at: stamp(),
          real,
        });
      }
    }
  }

  const links: PlanLink[] = [];
  const verdicts: PlanVerdict[] = [];
  const contactFor = (i: number) => contacts[i % 2];
  const addLink = (m: PlanMonth, i: number, created: Date, revoked: Date | null) => {
    const { tokenHash } = mint();
    const link: PlanLink = {
      id: uuid(),
      client_user_id: contactFor(i).id,
      token_hash: tokenHash,
      artifact_id: m.id,
      label: m.label,
      created_at: created.toISOString(),
      expires_at: addDays(created, REVIEW_LINK_TTL_DAYS).toISOString(),
      revoked_at: revoked ? revoked.toISOString() : null,
      built_by: SCALE_MINTED_BY,
    };
    links.push(link);
    m.status = 'sent';
    m.sent_at = link.created_at;
    m.built_by = SCALE_MINTED_BY;
    return link;
  };
  const answer = (link: PlanLink, i: number, verdict: PlanVerdict['verdict'], when: Date) => {
    verdicts.push({
      portal_token_id: link.id,
      verdict,
      responder_name: contactFor(i).name,
      note: verdict === 'changes_requested' ? 'Please swap the second week photos.' : null,
      responded_at: when.toISOString(),
    });
  };

  months.forEach((m, i) => {
    const isPast =
      m.kind === 'monthly' ? parseISO(m.month) < thisMonth : parseISO(m.range_end!) < day0;
    if (isPast) {
      const firstDay = parseISO(m.kind === 'campaign' ? m.range_start! : m.month);
      const sent = at(addDays(firstDay, -12), 10);
      const scenario = (i + n) % 8;
      if (scenario === 0) {
        // Changes requested, then resent: the answered link is revoked and superseded.
        const a = addLink(m, i, sent, addDays(sent, 4));
        answer(a, i, 'changes_requested', addDays(sent, 2));
        const b = addLink(m, i, addDays(sent, 4), null);
        answer(b, i, 'approved', addDays(sent, 6));
      } else if (scenario === 1) {
        // Revoked before the client answered, then sent again.
        addLink(m, i, sent, addDays(sent, 1));
        const b = addLink(m, i, addDays(sent, 1), null);
        answer(b, i, 'approved', addDays(sent, 3));
      } else if (scenario === 2) {
        const a = addLink(m, i, sent, null);
        answer(a, i, 'changes_requested', addDays(sent, 2));
      } else {
        const a = addLink(m, i, sent, null);
        answer(a, i, 'approved', addDays(sent, 2));
      }
      return;
    }
    const current = m.kind === 'monthly' && m.month === iso(thisMonth);
    const running = m.kind === 'campaign';
    if ((current && n % 2 === 1) || (running && n % 3 === 0)) {
      addLink(m, i, at(addDays(day0, current ? -3 : -2), 10), null);
    }
  });

  return { client, contacts, months, posts, platforms, assets, links, verdicts };
}
