import { beforeEach, describe, expect, it, vi } from 'vitest';

// A chainable stand-in for the Supabase builder that records every call per table.
const rec = vi.hoisted(() => ({ calls: [] as Array<{ table: string; op: string; args: unknown[] }> }));
vi.mock('./supabase/server', () => {
  const builder = (table: string): unknown => {
    const proxy: unknown = new Proxy(() => {}, {
      get(_t, prop: string) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
        }
        return (...args: unknown[]) => {
          rec.calls.push({ table, op: prop, args });
          return proxy;
        };
      },
    });
    return proxy;
  };
  return { supabaseServer: () => ({ from: builder }) };
});

const db = vi.hoisted(() => ({ q: vi.fn(), qOne: vi.fn() }));
vi.mock('@/lib/db', () => db);
vi.mock('server-only', () => ({}));

import {
  getCampaign,
  getOrCreateMonth,
  listAllMonths,
  listMonthsForClient,
  loadEngineSnapshot,
} from './queries';
import { getClientSnapshot } from '@/lib/command/queries';

const monthsCalls = () => rec.calls.filter((c) => c.table === 'months');
const filtersKind = (kind: string) =>
  monthsCalls().some((c) => c.op === 'eq' && c.args[0] === 'kind' && c.args[1] === kind);

beforeEach(() => {
  rec.calls.length = 0;
  db.q.mockReset();
  db.qOne.mockReset();
});

describe('monthly lookups never return a campaign row', () => {
  it('getOrCreateMonth filters kind = monthly', async () => {
    await getOrCreateMonth('c1', '2027-01-01').catch(() => {});
    expect(filtersKind('monthly')).toBe(true);
  });

  it('listAllMonths filters kind = monthly', async () => {
    await listAllMonths();
    expect(filtersKind('monthly')).toBe(true);
  });

  it('listMonthsForClient filters kind = monthly and the client', async () => {
    await listMonthsForClient('c1');
    expect(filtersKind('monthly')).toBe(true);
    expect(monthsCalls().some((c) => c.op === 'eq' && c.args[0] === 'client_id' && c.args[1] === 'c1')).toBe(true);
  });

  it('the engine snapshot reads only monthly calendars', async () => {
    await loadEngineSnapshot(new Date('2027-01-10T12:00:00Z')).catch(() => {});
    expect(filtersKind('monthly')).toBe(true);
  });

  it('the client snapshot counts this month from monthly calendars only', async () => {
    db.qOne.mockResolvedValue(null);
    db.q.mockResolvedValue([]);
    await getClientSnapshot('c1');
    const sql = db.qOne.mock.calls.map((c) => c[0] as string).find((s) => /from months/.test(s));
    expect(sql).toMatch(/kind = 'monthly'/);
  });
});

describe('getCampaign', () => {
  it('scopes by id, client and kind = campaign', async () => {
    await getCampaign('c1', '11111111-1111-4111-8111-111111111111');
    const eqs = monthsCalls().filter((c) => c.op === 'eq').map((c) => [c.args[0], c.args[1]]);
    expect(eqs).toEqual(
      expect.arrayContaining([
        ['id', '11111111-1111-4111-8111-111111111111'],
        ['client_id', 'c1'],
        ['kind', 'campaign'],
      ]),
    );
  });

  it('returns null for a malformed id without querying', async () => {
    expect(await getCampaign('c1', 'not-a-uuid')).toBeNull();
    expect(monthsCalls()).toHaveLength(0);
  });
});
