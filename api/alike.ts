/** Whether two plain values hold the same data, apart from the fields named in `skip`.
 * A field that is missing equals an empty one. */
export function alike(a: unknown, b: unknown, skip: readonly string[] = []): boolean {
  if ((a ?? null) === (b ?? null) || Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  const ours = a as Record<string, unknown>;
  const theirs = b as Record<string, unknown>;
  return Object.keys(ours).every((key) =>
    skip.includes(key) || alike(ours[key], theirs[key], skip)
  ) && Object.keys(theirs).every((key) =>
    Object.hasOwn(ours, key) || skip.includes(key) || (theirs[key] ?? null) === null
  );
}

const byline = (artist: unknown) => {
  const { id, title, portrait } = (artist ?? {}) as Record<string, unknown>;
  return [id, title, portrait];
};
/** Whether a card would look the same. An album's card names its artist, and
 * another album by that artist does not change it. `unseen` names fields that
 * the card does not show. */
export function sameCard(a: unknown, b: unknown, unseen?: readonly string[]): boolean {
  if (a && b && typeof a === "object" && typeof b === "object" && "album" in a && "album" in b) {
    const { artist: ours, ...left } = a as Record<string, unknown>;
    const { artist: theirs, ...right } = b as Record<string, unknown>;
    return alike(left, right, unseen) && alike(byline(ours), byline(theirs));
  }
  return alike(a, b, unseen);
}
