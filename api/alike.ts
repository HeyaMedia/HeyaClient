/** Whether two plain values hold the same data. */
export function alike(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) =>
      Object.hasOwn(b, key) &&
      alike((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    );
}

const byline = (artist: unknown) => {
  const { id, title, portrait } = (artist ?? {}) as Record<string, unknown>;
  return [id, title, portrait];
};
/** Whether a card would look the same. An album's card names its artist, and
 * another album by that artist does not change it. */
export function sameCard(a: unknown, b: unknown): boolean {
  if (a && b && typeof a === "object" && typeof b === "object" && "album" in a && "album" in b) {
    const { artist: ours, ...left } = a as Record<string, unknown>;
    const { artist: theirs, ...right } = b as Record<string, unknown>;
    return alike(left, right) && alike(byline(ours), byline(theirs));
  }
  return alike(a, b);
}
