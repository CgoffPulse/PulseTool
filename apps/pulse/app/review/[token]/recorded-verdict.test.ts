import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReviewVerdict } from '@/lib/social/types';
import { RecordedVerdict } from './_recorded-verdict';

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

function verdict(responded_at: string): ReviewVerdict {
  return {
    id: 'v1',
    portal_token_id: 't1',
    verdict: 'approved',
    responder_name: 'Michelle',
    note: null,
    responded_at,
  };
}

describe('the client page recorded verdict', () => {
  it('dates a 7pm Central answer on the Chicago day, not the UTC one, on a UTC server', () => {
    process.env.TZ = 'UTC';
    // 01:00Z on Dec 2 is 7pm on Dec 1 in Chicago.
    const html = renderToStaticMarkup(createElement(RecordedVerdict, { verdict: verdict('2026-12-02T01:00:00.000Z') }));
    expect(html).toContain('Michelle answered on Dec 1, 2026.');
    expect(html).not.toContain('Dec 2');
  });

  it('dates a just-after-midnight UTC answer on the Chicago day before', () => {
    process.env.TZ = 'UTC';
    // 00:05Z on Dec 1 is 6:05pm on Nov 30 in Chicago.
    const html = renderToStaticMarkup(createElement(RecordedVerdict, { verdict: verdict('2026-12-01T00:05:00.000Z') }));
    expect(html).toContain('Michelle answered on Nov 30, 2026.');
  });
});
