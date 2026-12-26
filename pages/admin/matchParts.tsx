// What the review queue and its lists share: an item beside its record, in words.
import { Text, View } from "nsh";
import type * as matching from "../../api/matching";
import { ink, radius, type } from "../../theme";
import { count, plural } from "./format";
import { narrow } from "./parts";

export const card = {
  borderRadius: radius.card,
  borderWidth: 1,
  borderColor: ink.rule,
  backgroundColor: ink.surface,
  overflow: "hidden" as const,
};
export const facts = (list: (string | number | null | undefined | false)[]) =>
  list.filter(Boolean).join("  ·  ");
/** "3:42" */
export const songTime = (ms: number) => {
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
/**
 * What the numbers say: "12 songs here, 14 there." Empty while one side is not known.
 * The editions of one album can differ: "12 songs here, 10 to 14 there."
 */
export const compared = (c: matching.Candidate) =>
  [
    c.duration_here_ms == null || c.duration_ms == null
      ? ""
      : Math.abs(c.duration_here_ms - c.duration_ms) > 5000
      ? "The length differs: " + songTime(c.duration_here_ms) + " here, " +
        songTime(c.duration_ms) + " there."
      : "The same length, " + songTime(c.duration_here_ms) + ".",
    c.songs_here == null || c.songs_there == null
      ? ""
      : c.songs_there_to != null && c.songs_there_to !== c.songs_there
      ? plural(c.songs_here, "song") + " here, " + count(c.songs_there) + " to " +
        count(c.songs_there_to) + " there."
      : c.songs_here === c.songs_there
      ? "Both have " + plural(c.songs_here, "song") + "."
      : plural(c.songs_here, "song") + " here, " + count(c.songs_there) + " there.",
    c.year_here == null || c.year_there == null || c.year_here === c.year_there
      ? ""
      : c.year_here + " here, " + c.year_there + " there.",
  ].filter(Boolean);
/** One side of a match. */
export function Half(p: { title: string; note: string }) {
  return (
    <View style={{ flex: narrow() ? undefined : 1, minWidth: 0, gap: 2 }}>
      <Text style={[type.label, { numberOfLines: 1 }]}>{p.title}</Text>
      {p.note
        ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.note}</Text>
        : null}
    </View>
  );
}
