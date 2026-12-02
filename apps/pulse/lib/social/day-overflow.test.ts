import { describe, expect, it } from 'vitest';
import { DAY_POST_LIMIT, overflowLabel } from './day-overflow';

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}` }));

describe('overflowLabel', () => {
  it('is null when everything fits', () => {
    expect(DAY_POST_LIMIT).toBe(4);
    expect(overflowLabel(mk(4), () => true)).toBeNull();
  });

  it('says only how many more when none of the hidden posts is new', () => {
    // p5 to p7 are hidden; only p1 is new, and it is visible.
    expect(overflowLabel(mk(7), (p) => p.id === 'p1')).toBe('+3 more');
  });

  it('counts added after review among the hidden posts only', () => {
    expect(overflowLabel(mk(7), (p) => p.id === 'p6')).toBe('+3 more, 1 added after review');
    expect(overflowLabel(mk(7), (p) => p.id === 'p5' || p.id === 'p7')).toBe('+3 more, 2 added after review');
  });

  it('has no dashes in the copy', () => {
    expect(overflowLabel(mk(6), () => true)).toBe('+2 more, 2 added after review');
    expect(overflowLabel(mk(6), () => true)).not.toMatch(/[–—]/);
  });
});
