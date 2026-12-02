/** Posts a calendar day shows before it collapses the rest into one line. */
export const DAY_POST_LIMIT = 4;

/**
 * The line under a day's posts: how many are hidden and how many of those were
 * added after the client's review. Null when every post is visible.
 */
export function overflowLabel<T>(
  posts: T[],
  isAddedAfterReview: (post: T) => boolean,
  limit: number = DAY_POST_LIMIT,
): string | null {
  const hidden = posts.slice(limit);
  if (hidden.length === 0) return null;
  const added = hidden.filter(isAddedAfterReview).length;
  return added > 0 ? `+${hidden.length} more, ${added} added after review` : `+${hidden.length} more`;
}
