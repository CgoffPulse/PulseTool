import { describe, expect, it } from 'vitest';
import {
  STAGE_BEFORE_POSTED,
  statusAfterPlatformSet,
  statusAfterPostedTick,
  ticksAfterStatusChange,
} from './posted-sync';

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

describe('statusAfterPlatformSet', () => {
  it('is Posted when every platform left is posted', () => {
    expect(statusAfterPlatformSet('scheduled', [true, true])).toBe('posted');
  });
  it('moves a Posted post back one stage when an unposted platform is added', () => {
    expect(statusAfterPlatformSet('posted', [true, false])).toBe('scheduled');
  });
  it('leaves the status with no platforms, or when nothing is posted on a post that was not Posted', () => {
    expect(statusAfterPlatformSet('posted', [])).toBe('posted');
    expect(statusAfterPlatformSet('edited', [false])).toBe('edited');
  });
});

describe('ticksAfterStatusChange', () => {
  it('marks every platform when the post becomes Posted', () => {
    expect(ticksAfterStatusChange('scheduled', 'posted')).toBe('mark_all');
  });
  it('clears every tick when a Posted post moves to an earlier stage', () => {
    expect(ticksAfterStatusChange('posted', 'scheduled')).toBe('clear_all');
    expect(ticksAfterStatusChange('posted', 'planned')).toBe('clear_all');
  });
  it('leaves the ticks for any other change', () => {
    expect(ticksAfterStatusChange('posted', 'posted')).toBe('none');
    expect(ticksAfterStatusChange('planned', 'edited')).toBe('none');
  });
});
