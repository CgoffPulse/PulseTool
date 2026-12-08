import { describe, expect, it } from 'vitest';
import { removalPrompt } from './platform-toggle';

const rows = [
  { platform: 'Instagram', posted_at: '2026-12-02T10:00:00.000Z' },
  { platform: 'TikTok', posted_at: null },
];

describe('removalPrompt', () => {
  it('asks first when the platform was marked posted, using its name', () => {
    expect(removalPrompt(rows, 'Instagram')).toBe(
      'Instagram was marked posted. Remove it and its posted date?',
    );
  });

  it('does not ask for a platform that is selected but not posted', () => {
    expect(removalPrompt(rows, 'TikTok')).toBeNull();
  });

  it('does not ask for a platform that is not selected at all', () => {
    expect(removalPrompt(rows, 'LinkedIn')).toBeNull();
  });

  it('treats an empty posted_at as unposted', () => {
    expect(removalPrompt([{ platform: 'Facebook', posted_at: '' }], 'Facebook')).toBeNull();
  });

  it('has no dashes in the copy', () => {
    expect(removalPrompt(rows, 'Instagram')).not.toMatch(/[–—]/);
  });
});
