import { createHash, randomBytes } from 'node:crypto';

export const REVIEW_LINK_TTL_DAYS = 90;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const DAY_MS = 86_400_000;

/** 32 random bytes as base64url (43 chars). The raw token is shown once; only the hash is stored. */
export function mintToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

/** Lowercase hex SHA-256 (64 chars). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Guard so malformed input never reaches a query. */
export function isWellFormedToken(token: string): boolean {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

/** Exactly REVIEW_LINK_TTL_DAYS * 86_400_000 ms after mintedAt; does not mutate it. */
export function reviewExpiry(mintedAt: Date): Date {
  return new Date(mintedAt.getTime() + REVIEW_LINK_TTL_DAYS * DAY_MS);
}
