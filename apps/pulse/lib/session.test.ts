import { describe, expect, it } from 'vitest';
import { devAuthEmail, isAllowedEmail, isPublicPath } from './session';

describe('isAllowedEmail', () => {
  it('accepts an address on the Pulse domain', () => {
    expect(isAllowedEmail('christian@pulsecommunityagency.com')).toBe(true);
  });
  it('is case insensitive on the domain', () => {
    expect(isAllowedEmail('Christian@PulseCommunityAgency.COM')).toBe(true);
  });
  it('rejects a gmail address, null and undefined', () => {
    expect(isAllowedEmail('someone@gmail.com')).toBe(false);
    expect(isAllowedEmail(null)).toBe(false);
    expect(isAllowedEmail(undefined)).toBe(false);
    expect(isAllowedEmail('')).toBe(false);
    expect(isAllowedEmail('pulsecommunityagency.com')).toBe(false);
  });
  it('rejects a lookalike that only contains the domain', () => {
    expect(isAllowedEmail('x@pulsecommunityagency.com.attacker.test')).toBe(false);
    expect(isAllowedEmail('x@evilpulsecommunityagency.com')).toBe(false);
    expect(isAllowedEmail('x@sub.pulsecommunityagency.com')).toBe(false);
    expect(isAllowedEmail('x@pulsecommunityagency.com@attacker.test')).toBe(false);
  });
});

describe('isPublicPath', () => {
  it('passes the review page and its subpaths', () => {
    expect(isPublicPath('/review')).toBe(true);
    expect(isPublicPath('/review/abc')).toBe(true);
    expect(isPublicPath('/review/abc/archive')).toBe(true);
  });
  it('passes the sign in flow and health', () => {
    expect(isPublicPath('/sign-in')).toBe(true);
    expect(isPublicPath('/auth/callback')).toBe(true);
    expect(isPublicPath('/api/health')).toBe(true);
  });
  it('passes every cron and webhook route', () => {
    for (const p of [
      '/api/cron/crm-followups',
      '/api/cron/digest-monthly-client',
      '/api/cron/digest-weekly',
      '/api/cron/generate-insights',
      '/api/cron/generate-recommendations',
      '/api/cron/ingest-ga4',
      '/api/cron/ingest-meta',
      '/api/cron/refresh-monitors',
      '/api/cron/regenerate-notifications',
      '/api/cron/signals-auto-close',
      '/api/cron/signals-ingest',
      '/api/cron/tag-posts',
      '/api/webhooks/github',
      '/api/webhooks/vercel',
    ]) {
      expect(isPublicPath(p), p).toBe(true);
    }
  });
  it('passes the two bearer-authenticated Voice gateway routes, exactly', () => {
    expect(isPublicPath('/api/llm/run')).toBe(true);
    expect(isPublicPath('/api/llm/structured')).toBe(true);
    expect(isPublicPath('/api/llm/runner')).toBe(false);
    expect(isPublicPath('/api/llm/structured-extra')).toBe(false);
  });
  it('matches whole segments, not prefixes', () => {
    expect(isPublicPath('/reviewer')).toBe(false);
    expect(isPublicPath('/api/cronjobs')).toBe(false);
    expect(isPublicPath('/sign-in-now')).toBe(false);
    expect(isPublicPath('/api/healthz')).toBe(false);
  });
  it('gates internal pages and internal api routes', () => {
    expect(isPublicPath('/')).toBe(false);
    expect(isPublicPath('/workbench')).toBe(false);
    expect(isPublicPath('/api/tasks')).toBe(false);
    expect(isPublicPath('/api/llm/caption')).toBe(false);
    expect(isPublicPath('/api/monitor/deploy')).toBe(false);
    expect(isPublicPath('/api/integrations/meta/callback')).toBe(false);
  });
});

describe('devAuthEmail', () => {
  it('returns the email only outside production, on localhost, for a Pulse address', () => {
    expect(
      devAuthEmail(
        { NODE_ENV: 'development', DEV_AUTH_EMAIL: 'dev@pulsecommunityagency.com' },
        'localhost:3000'
      )
    ).toBe('dev@pulsecommunityagency.com');
    expect(
      devAuthEmail(
        { NODE_ENV: 'development', DEV_AUTH_EMAIL: 'dev@pulsecommunityagency.com' },
        '127.0.0.1:3107'
      )
    ).toBe('dev@pulsecommunityagency.com');
  });
  it('is null in production even when set', () => {
    expect(
      devAuthEmail(
        { NODE_ENV: 'production', DEV_AUTH_EMAIL: 'dev@pulsecommunityagency.com' },
        'localhost:3000'
      )
    ).toBeNull();
  });
  it('is null on any host other than localhost or 127.0.0.1', () => {
    expect(
      devAuthEmail(
        { NODE_ENV: 'development', DEV_AUTH_EMAIL: 'dev@pulsecommunityagency.com' },
        'calendar.pulsecommunityagency.com'
      )
    ).toBeNull();
    expect(
      devAuthEmail(
        { NODE_ENV: 'development', DEV_AUTH_EMAIL: 'dev@pulsecommunityagency.com' },
        'localhost.attacker.test'
      )
    ).toBeNull();
    expect(
      devAuthEmail({ NODE_ENV: 'development', DEV_AUTH_EMAIL: 'dev@pulsecommunityagency.com' }, null)
    ).toBeNull();
  });
  it('is null for a non Pulse address', () => {
    expect(
      devAuthEmail({ NODE_ENV: 'development', DEV_AUTH_EMAIL: 'x@gmail.com' }, 'localhost:3000')
    ).toBeNull();
  });
  it('is null when unset', () => {
    expect(devAuthEmail({ NODE_ENV: 'development' }, 'localhost:3000')).toBeNull();
    expect(devAuthEmail({ NODE_ENV: 'development', DEV_AUTH_EMAIL: '' }, 'localhost:3000')).toBeNull();
  });
});
