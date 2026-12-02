/**
 * Unticking a platform chip deletes its row, and with it the posted date.
 * Returns the question to ask first when that row was marked posted, or null
 * when the platform can go without asking.
 */
export function removalPrompt(
  rows: Array<{ platform: string; posted_at: string | null }>,
  platform: string,
): string | null {
  const row = rows.find((r) => r.platform === platform);
  if (!row || !row.posted_at) return null;
  return `${platform} was marked posted. Remove it and its posted date?`;
}
