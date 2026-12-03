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

/** Choosing Posted in the pipeline marks every platform on the post posted. */
export function marksAllPlatformsPosted(status: PostStatus | undefined): boolean {
  return status === 'posted';
}
