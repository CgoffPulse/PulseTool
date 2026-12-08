import { POST_PIPELINE, type PostStatus } from './types';

/** The stage a post falls back to when it stops being fully posted. */
export const STAGE_BEFORE_POSTED: PostStatus = POST_PIPELINE[POST_PIPELINE.indexOf('posted') - 1];

/**
 * The post status after one platform's posted tick changed, so the status
 * pipeline and the per platform ticks never disagree.
 *
 * - Ticking the last unposted platform makes the post Posted.
 * - Unticking any platform on a Posted post moves it back one stage.
 * - Anything else leaves the status alone.
 *
 * `postedAfter` holds every platform's posted flag after the change.
 */
export function statusAfterPostedTick(
  status: PostStatus,
  postedAfter: boolean[],
  ticked: boolean,
): PostStatus {
  if (ticked) {
    return postedAfter.length > 0 && postedAfter.every(Boolean) ? 'posted' : status;
  }
  return status === 'posted' ? STAGE_BEFORE_POSTED : status;
}

/**
 * The post status after its platform list changed (chips added or removed):
 * Posted when it has at least one platform and every one is posted, back one
 * stage when it was Posted and any platform is not, otherwise unchanged.
 */
export function statusAfterPlatformSet(status: PostStatus, posted: boolean[]): PostStatus {
  if (posted.length > 0 && posted.every(Boolean)) return 'posted';
  if (status === 'posted' && posted.some(p => !p)) return STAGE_BEFORE_POSTED;
  return status;
}

/**
 * What a pipeline status change does to the platform ticks.
 * - Choosing Posted marks every platform posted.
 * - Moving a Posted post back to an earlier stage clears every tick (R43).
 * - Anything else leaves the ticks alone.
 */
export function ticksAfterStatusChange(
  from: PostStatus,
  to: PostStatus,
): 'mark_all' | 'clear_all' | 'none' {
  if (to === 'posted') return from === 'posted' ? 'none' : 'mark_all';
  if (from === 'posted') return 'clear_all';
  return 'none';
}
