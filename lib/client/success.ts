export function claimSuccessOnce(
  seenIds: Set<string>,
  id: string,
): boolean {
  if (seenIds.has(id)) return false;
  seenIds.add(id);
  return true;
}
