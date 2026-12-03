import { describe, expect, it } from 'vitest';
import { STAGE_BEFORE_POSTED, marksAllPlatformsPosted, statusAfterPostedTick } from './posted-sync';

describe('statusAfterPostedTick', () => {
  it('makes the post Posted when the last unposted platform is ticked', () => {
    expect(statusAfterPostedTick('scheduled', [true, true], true)).toBe('posted');
    expect(statusAfterPostedTick('planned', [true], true)).toBe('posted');
  });

  it('leaves the status while another platform is still unposted', () => {
    expect(statusAfterPostedTick('scheduled', [true, false], true)).toBe('scheduled');
  });

  it('moves a Posted post back one stage when a platform is unticked', () => {
    expect(STAGE_BEFORE_POSTED).toBe('scheduled');
    expect(statusAfterPostedTick('posted', [false, true], false)).toBe('scheduled');
  });

  it('leaves a post that was not Posted alone on an untick', () => {
    expect(statusAfterPostedTick('edited', [false], false)).toBe('edited');
  });

  it('never makes a post with no platforms Posted', () => {
    expect(statusAfterPostedTick('scheduled', [], true)).toBe('scheduled');
  });
});

describe('marksAllPlatformsPosted', () => {
  it('is true only for Posted', () => {
    expect(marksAllPlatformsPosted('posted')).toBe(true);
    expect(marksAllPlatformsPosted('scheduled')).toBe(false);
    expect(marksAllPlatformsPosted(undefined)).toBe(false);
  });
});
