// What the review queue and its lists share: an item beside its record, in words.
import { Text, View } from "nsh";
import { plural, t } from "../../i18n";
import type * as matching from "../../api/matching";
import { curve, ink, radius, slab, type } from "../../theme";
import { count } from "./format";
import { narrow } from "./parts";

export const card = {
  get borderRadius() {
    return radius.card;
  },
  get borderCurve() {
    return curve();
  },
  borderWidth: 1,
  borderColor: ink.rule,
  backgroundColor: ink.surface,
  ...slab(),
  overflow: "hidden" as const,
};
export const facts = (list: (string | number | null | undefined | false)[]) =>
  list.filter(Boolean).join("  ·  ");
/** "3:42" */
export const songTime = (ms: number) => {
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
export const lengthDiffers = (c: matching.Candidate) =>
  c.duration_here_ms != null && c.duration_ms != null &&
  Math.abs(c.duration_here_ms - c.duration_ms) > 5000;
/**
 * What the numbers say, the length first: "12 songs here, 14 there." Empty while one side is not known.
 * The editions of one album can differ: "12 songs here, 10 to 14 there."
 */
export const compared = (c: matching.Candidate) =>
  [
    c.duration_here_ms == null || c.duration_ms == null
      ? ""
      : lengthDiffers(c)
      ? t("The length differs: {durationHere} here, {duration} there.", {
        durationHere: songTime(c.duration_here_ms),
        duration: songTime(c.duration_ms),
      })
      : t("The same length, {durationHere}.", { durationHere: songTime(c.duration_here_ms) }),
    c.songs_here == null || c.songs_there == null
      ? ""
      : c.songs_there_to != null && c.songs_there_to !== c.songs_there
      ? plural(
        c.songs_here,
        "{n} song here, {songsThere} to {songsThereTo} there.",
        "{n} songs here, {songsThere} to {songsThereTo} there.",
        { songsThere: count(c.songs_there), songsThereTo: count(c.songs_there_to) },
      )
      : c.songs_here === c.songs_there
      ? plural(c.songs_here, "Both have {n} song.", "Both have {n} songs.")
      : plural(
        c.songs_here,
        "{n} song here, {songsThere} there.",
        "{n} songs here, {songsThere} there.",
        { songsThere: count(c.songs_there) },
      ),
    c.year_here == null || c.year_there == null || c.year_here === c.year_there
      ? ""
      : t("{yearHere} here, {yearThere} there.", {
        yearHere: c.year_here,
        yearThere: c.year_there,
      }),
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

const kinds: Record<string, (n: number) => string> = {
  album: (n) => plural(n, "{n} album", "{n} albums"),
  track: (n) => plural(n, "{n} song", "{n} songs"),
  artist: (n) => plural(n, "{n} artist", "{n} artists"),
  music_video: (n) => plural(n, "{n} music video", "{n} music videos"),
  movie: (n) => plural(n, "{n} movie", "{n} movies"),
  series: (n) => plural(n, "{n} series", "{n} series"),
  book: (n) => plural(n, "{n} book", "{n} books"),
  audiobook: (n) => plural(n, "{n} audiobook", "{n} audiobooks"),
};
/** "4 albums", by the kind of the server. */
export const things = (n: number, kind: string) =>
  (kinds[kind] ?? ((n) => plural(n, "{n} item", "{n} items")))(n);
