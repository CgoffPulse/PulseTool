import { describe, expect, it } from 'vitest';
import {
  REVIEW_LINK_TTL_DAYS,
  hashToken,
  isWellFormedToken,
  mintToken,
  reviewExpiry,
} from './tokens';

describe('mintToken', () => {
  it('returns a 43 character base64url token', () => {
    expect(mintToken().token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('returns a hash different from the token', () => {
    const { token, tokenHash } = mintToken();
    expect(tokenHash).not.toBe(token);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
  it('never repeats across 1000 calls', () => {
    const tokens = new Set<string>();
    const hashes = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const m = mintToken();
      tokens.add(m.token);
      hashes.add(m.tokenHash);
    }
    expect(tokens.size).toBe(1000);
    expect(hashes.size).toBe(1000);
  });
});

describe('hashToken', () => {
  it('is stable for the same input', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
  it('differs for inputs one character apart', () => {
    expect(hashToken('abc')).not.toBe(hashToken('abd'));
  });
  it('matches the hash mintToken returned', () => {
    const { token, tokenHash } = mintToken();
    expect(hashToken(token)).toBe(tokenHash);
  });
});

describe('isWellFormedToken', () => {
  it('rejects empty, wrong length and non url-safe input', () => {
    expect(isWellFormedToken('')).toBe(false);
    expect(isWellFormedToken("' or 1=1 --")).toBe(false);
    expect(isWellFormedToken('../../etc/passwd')).toBe(false);
    expect(isWellFormedToken('a'.repeat(42))).toBe(false);
    expect(isWellFormedToken('a'.repeat(44))).toBe(false);
    expect(isWellFormedToken('a'.repeat(42) + '=')).toBe(false);
    expect(isWellFormedToken('a'.repeat(42) + '+')).toBe(false);
    expect(isWellFormedToken('a'.repeat(42) + '/')).toBe(false);
    expect(isWellFormedToken('a'.repeat(42) + ' ')).toBe(false);
    expect(isWellFormedToken('a'.repeat(42) + '\n')).toBe(false);
    expect(isWellFormedToken(undefined as unknown as string)).toBe(false);
  });
  it('accepts a freshly minted token', () => {
    expect(isWellFormedToken(mintToken().token)).toBe(true);
    expect(isWellFormedToken('a'.repeat(43))).toBe(true);
  });
});

describe('reviewExpiry', () => {
  it('is exactly 90 days after mintedAt', () => {
    const mintedAt = new Date('2026-12-01T10:00:00.000Z');
    const before = mintedAt.getTime();
    const expiry = reviewExpiry(mintedAt);
    expect(REVIEW_LINK_TTL_DAYS).toBe(90);
    expect(expiry.getTime() - before).toBe(90 * 86_400_000);
    expect(mintedAt.getTime()).toBe(before);
  });
});
