// What a person decides about one item of the review: whether the match it has is right, or
// which title it is. The words for its state and its reason are here too.
import { Text, View } from "nsh";
import { later, said, t } from "../../i18n";
import { fromSay, fromSays } from "../../i18n/say";
import type { MatchAssessment, ReviewRow } from "../../api/libraryReview";
import type { Schema } from "../../api/client";
import { ArtView, Button } from "../../components/Controls";
import { ink, rounding, row, type } from "../../theme";
import { named, problem } from "./format";

/** The item has a record that Heya shows, and no other one is on its way. */
export const hasMatch = (item: ReviewRow) => !!item.entity_id && item.state === "ready";
/** The item has a match, and the names or tags speak against it. */
export const inDoubt = (item: ReviewRow) => hasMatch(item) && item.status === "pending";
/** The choice that keeps a match. Servers before 0.1.6 send no `kept` and know only `reject`. */
export const keeping = (item: ReviewRow) =>
  (item.kept as boolean | undefined) === undefined ? "reject" : "keep";
/** A person decided about it: the match stays, or it stays without one. */
export const decided = (item: ReviewRow) => item.kept || item.status === "rejected";

/** Where the item stands, by what a person can do about it. */
export function standing(item: ReviewRow) {
  if (item.kept) return t("Match kept");
  switch (item.status) {
    case "pending":
      return hasMatch(item)
        ? t("Is this match right?")
        : ["queued", "pending"].includes(item.state ?? "")
        ? t("Looking it up")
        : t("Needs your choice");
    case "matched":
      return t("Matched");
    case "rejected":
      return hasMatch(item) ? t("Match kept") : t("Left without a match");
    case "retryable":
      return t("Can be tried again");
    case "blocked":
      return item.enabled ? t("Waits for another item") : t("Not looked up online");
    default:
      return named(item.status);
  }
}

const reasons: Record<string, string> = {
  sidecar_conflict: later("The NFO file and the file or folder name say different things."),
  sidecar_unverified: later("Nothing in the file or folder name confirms what the NFO file says."),
  invalid_sidecar: later("Heya could not read the NFO file."),
};
export const why = (item: ReviewRow) =>
  item.reason === "ready" ? "" : said(reasons[item.reason]) ??
    (fromSays(item.reason_say, item.reason_text) || problem(item.reason));

/** The counters above the list: what there is to do, and only where there is something. */
export const tallies = (counts: Schema["ReviewCounts"]) =>
  [
    { label: t("Need a decision"), value: counts.pending },
    { label: t("Can be tried again"), value: counts.retryable },
    { label: t("Wait for another item"), value: counts.blocked },
    { label: t("Decided by you"), value: counts.rejected },
    { label: t("Matched"), value: counts.matched },
  ].filter((cell) => cell.value > 0);

interface Side {
  from: string;
  title: string;
  facts: string;
}
const places: Record<Schema["NoteSource"], string> = {
  file: later("The file name says"),
  folder: later("The folder says"),
  nfo: later("The NFO file says"),
  tags: later("The tags say"),
  heya: later("Heya shows"),
};
/** What each place says when the server names them, Heya last. */
const saidBy = (conflict: Schema["NoteConflict"]): Side[] =>
  conflict.sides.map((side) => ({
    from: said(places[side.from]),
    title: side.title ?? "",
    facts: [
      side.year,
      side.season == null ? "" : t("Season {season}", { season: side.season }),
      side.episode == null ? "" : t("Episode {episode}", { episode: side.episode }),
      ...side.ids.map((id) => named(id.scheme) + " " + id.value),
    ].filter(Boolean).join("  ·  "),
  })).filter((side) => side.title || side.facts);

function sidesOf(item: ReviewRow, match?: MatchAssessment): Side[] {
  if (item.conflict) return saidBy(item.conflict);
  if (!match) return [];
  const ids = (side: "local" | "provider") =>
    match.identifiers.map((id) => named(id.scheme) + " " + id[side]);
  const facts = (...all: (string | number | null | undefined)[]) =>
    all.filter(Boolean).join("  ·  ");
  return [
    {
      from: t("The file or folder name says"),
      title: item.parsed.title ?? match.local_title,
      facts: facts(item.parsed.year, ...ids("local")),
    },
    { from: t("The NFO file says"), title: match.sidecar_titles.join(" · "), facts: "" },
    { from: t("The tags say"), title: match.embedded_titles.join(" · "), facts: "" },
    {
      from: t("Heya shows"),
      title: match.display_title ?? item.title,
      facts: facts(item.year, ...ids("provider")),
    },
  ].filter((side) => !!side.title);
}

/** What a disagreement is about, in the words of the server. */
const abouts: Record<string, string> = {
  movie: later("The movie", "heading: what the sources below name"),
  series: later("The series", "heading: what the sources below name"),
  season: later("The season", "heading: what the sources below name"),
  episode: later("The episode", "heading: what the sources below name"),
  album: later("The album", "heading: what the sources below name"),
  artist: later("The artist", "heading: what the sources below name"),
};

/** What the names, the NFO file and Heya say, beside each other. */
export function Sides(p: { item: ReviewRow; match?: MatchAssessment }) {
  const same = !p.item.conflict && !!p.match && p.match.identifiers.length > 0 &&
    p.match.identifiers.every((id) => id.local === id.provider);
  return (
    <View style={{ gap: 12 }}>
      {p.item.conflict && p.item.conflict.about !== p.item.kind &&
          abouts[p.item.conflict.about]
        ? <Text style={type.label}>{said(abouts[p.item.conflict.about])}</Text>
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap", alignItems: "stretch" }]}>
        <Each of={sidesOf(p.item, p.match)} key={(side) => side.from}>
          {(side) => (
            <View
              style={{
                flex: 1,
                minWidth: 190,
                gap: 5,
                padding: 14,
                ...rounding.button,
                backgroundColor: ink.raised,
              }}
            >
              <Text style={type.meta}>{side().from}</Text>
              {side().title
                ? <Text style={[type.title, { fontSize: 15 }]}>{side().title}</Text>
                : null}
              {side().facts ? <Text style={type.meta}>{side().facts}</Text> : null}
            </View>
          )}
        </Each>
      </View>
      {same
        ? (
          <Text style={type.body}>
            {t("Both sides have the same ID, so this is very likely the right title.")}
          </Text>
        )
        : null}
    </View>
  );
}

const square = (kind: string) => ["artist", "album", "track"].includes(kind);

/** The best suggestion for an item without a match. */
export function Suggestion(p: {
  item: ReviewRow;
  hit: Schema["Candidate"];
  locked: boolean;
  take: (choice: string) => void;
}) {
  const hit = p.hit;
  return (
    <View style={{ gap: 8 }}>
      <Text style={type.label}>{t("Is it this one?")}</Text>
      <View
        testID="review-suggestion"
        style={[row, {
          gap: 14,
          padding: 14,
          ...rounding.button,
          backgroundColor: ink.raised,
          flexWrap: "wrap",
        }]}
      >
        <View style={{ width: 72, aspectRatio: square(p.item.kind) ? 1 : 2 / 3 }}>
          <ArtView
            src={hit.poster ?? undefined}
            radius={6}
            fallbackIcon={square(p.item.kind) ? "music" : "movie"}
          />
        </View>
        <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
          <Text style={[type.title, { fontSize: 16 }]}>{hit.title}</Text>
          <Text style={type.meta}>
            {[named(hit.kind), hit.year, hit.artist, hit.note].filter(Boolean).join("  ·  ")}
          </Text>
          {hit.why.length
            ? (
              <Text style={type.meta}>
                {hit.why.map((text, i) => fromSay(hit.why_say?.[i], text)).join(" ")}
              </Text>
            )
            : null}
        </View>
        <Button
          primary
          small
          id="review-yes"
          label={t("Yes, this is it")}
          about={hit.title}
          disabled={p.locked}
          press={() => p.take(hit.choice)}
        />
      </View>
    </View>
  );
}
