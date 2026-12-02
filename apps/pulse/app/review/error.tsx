'use client';

import { UNAVAILABLE_MESSAGE } from '@/lib/social/review-messages';
import { LinkStatusMessage } from './_link-status';

/**
 * Branded fallback for a render-time failure on the review route. Shows the
 * temporary message only: never the error text, stack or digest.
 */
export default function ReviewError() {
  return <LinkStatusMessage message={UNAVAILABLE_MESSAGE} />;
}
