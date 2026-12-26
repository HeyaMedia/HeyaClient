import { Text, View } from "nsh";
import { later, number, plural, said, t } from "../../i18n";
import { Button } from "../../components/Controls";
import type { MatchAssessment } from "../../api/libraryReview";
import { ink, rounding, row, type } from "../../theme";
import type { Schema } from "../../api/client";
import type { Hit } from "../../api/types";
import { named, type Tone } from "./format";
import { Badge } from "./parts";

const confidence = (): Record<MatchAssessment["confidence"], { label: string; tone: Tone }> => ({
  conflicting: { label: t("Evidence disagrees"), tone: "poor" },
  verified_ids: { label: t("Confirmed by ID"), tone: "good" },
  supported: { label: t("Fits"), tone: "good" },
  position_only: { label: t("Number only"), tone: "fair" },
  unverified: { label: t("Unverified match"), tone: "fair" },
  unmatched: { label: t("No match"), tone: "quiet" },
});

const reasons: Record<MatchAssessment["reasons"][number], string> = {
  missing_series: later("The series needs a match."),
  missing_parent: later("The parent record needs a match."),
  no_lookup: later("Heya has not looked for this yet."),
  no_candidate: later("Heya found nothing that fits."),
  needs_selection: later("Compare the candidates before choosing a match."),
  lookup_failed: later("The last search failed."),
  pending: later("Heya is looking for this now."),
  manual_choice: later("An administrator selected this match."),
  acoustic_fingerprint: later("Heya recognized the sound."),
  fingerprint_available: later("An audio fingerprint is available."),
  ignored_musicbrainz_id: later("Heya ignored an invalid MusicBrainz ID in the tags."),
  shared_file: later("Several episodes share this file. The NFO may describe only the first one."),
  matching_id: later("An ID in the file agrees."),
  conflicting_id: later("An ID in the file differs."),
  title_agrees: later("The titles agree."),
  embedded_title_agrees: later("The embedded title agrees."),
  embedded_title_conflict: later("The embedded title differs from the catalog."),
  sidecar_agrees: later("The NFO title agrees."),
  sidecar_conflict: later("The NFO title differs from the catalog."),
  numbered_slot: later("Heya used the episode number."),
  series_order: later("Heya used the series order."),
  related_record: later("Heya used the parent record."),
  saved_binding: later("This item has a saved match."),
  binding_conflict: later("The current evidence conflicts with the saved match."),
};

type Evidence = Schema["FingerprintCandidate"]["agreed"][number];
const evidence: Record<string, string> = {
  duration: "length",
  recording_id: later("recording ID"),
  isrc: "ISRC",
};
const listed = (names: Evidence[]) => names.map((n) => said(evidence[n]) ?? n).join(", ");
/** How far a recording's length is from the file's. */
const offBy = (ms: number | null | undefined) =>
  ms == null
    ? ""
    : ms < 1000
    ? t("same length")
    : t("{ms} s difference", { ms: number(ms / 1000, 1) });
const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

/** Why a track was matched by its sound. */
function SoundMatch(p: { match: Schema["FingerprintMatch"] }) {
  return (
    <View testID="sound-match" style={{ gap: 3 }}>
      <Text style={type.body}>
        {t("Matched by sound  ·  {score}%  ·  {durationDifference}", {
          score: Math.round(p.match.score * 100),
          durationDifference: offBy(p.match.duration_difference_ms),
        })}
      </Text>
      {p.match.agreed.length
        ? <Text style={type.meta}>{t("Agrees: {agreed}", { agreed: listed(p.match.agreed) })}</Text>
        : null}
      {p.match.alternatives
        ? (
          <Text style={type.meta}>
            {plural(
              p.match.alternatives,
              "{n} other recording of the same song also fit.",
              "{n} other recordings of the same song also fit.",
            )}
          </Text>
        )
        : null}
    </View>
  );
}

/** What the sound lookup found for one candidate, and why Heya did not pick it. */
export function SoundCandidate(p: { hit: Hit; compared?: Schema["FingerprintCandidate"] }) {
  const recording = p.hit.recording!;
  const albums = (recording.release_groups ?? []).slice(0, 3).map((g) => g.title);
  const facts = [
    t("{score}% sound match", { score: Math.round(recording.score * 100) }),
    recording.duration_ms ? clock(recording.duration_ms) : "",
    offBy(p.compared?.duration_difference_ms),
  ].filter(Boolean);
  return (
    <View style={{ gap: 3 }}>
      {recording.artists?.length
        ? <Text style={type.body}>{recording.artists.join(", ")}</Text>
        : null}
      <Text style={type.meta}>{facts.join("  ·  ")}</Text>
      {albums.length
        ? <Text style={type.meta}>{t("On {albums}", { albums: albums.join(", ") })}</Text>
        : null}
      {p.compared?.agreed.length
        ? (
          <Text style={type.meta}>
            {t("Agrees: {agreed}", { agreed: listed(p.compared.agreed) })}
          </Text>
        )
        : null}
      {p.compared?.held.length
        ? (
          <Text style={[type.meta, { color: ink.fair }]}>
            {t("Needs a check: {held}", { held: listed(p.compared.held) })}
          </Text>
        )
        : null}
    </View>
  );
}

export function MatchEvidence(p: {
  data: MatchAssessment;
  locked: boolean;
  openParent: (id: string) => void;
}) {
  const match = p.data;
  const badge = confidence()[match.confidence];
  const titles = [
    [t("From the files"), match.local_title],
    [t("In the file"), match.embedded_titles.join(" · ")],
    ["NFO", match.sidecar_titles.join(" · ")],
    [t("Shown in Heya"), match.display_title],
  ].filter(([, value]) => !!value);
  return (
    <View
      style={{ padding: 14, gap: 10, ...rounding.button, backgroundColor: ink.raised }}
    >
      <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
        <Text style={type.label}>{t("Why this match")}</Text>
        <Badge id="match-confidence" label={badge.label} tone={badge.tone} />
        {match.provider_id && !match.downloaded
          ? <Badge label={t("Details pending")} tone="quiet" />
          : null}
      </View>
      <Each of={titles} key={(pair) => pair[0]!}>
        {(pair) => (
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            <Text style={[type.meta, { width: 96 }]}>{pair()[0]}</Text>
            <Text style={[type.body, { flex: 1, minWidth: 150 }]}>{pair()[1]}</Text>
          </View>
        )}
      </Each>
      <Each of={match.identifiers} key={(id) => id.scheme + ":" + id.local + ":" + id.provider}>
        {(id) => (
          <Text style={[type.meta, { color: id().local === id().provider ? ink.muted : ink.fair }]}>
            {named(id().scheme) + " · " +
              (id().local === id().provider ? id().local : t("Local {local} · Catalog {provider}", {
                local: id().local,
                provider: id().provider,
              }))}
          </Text>
        )}
      </Each>
      {match.fingerprint ? <SoundMatch match={match.fingerprint} /> : null}
      <Text style={type.meta}>{match.reasons.map((r) => said(reasons[r])).join(" ")}</Text>
      {match.review_id !== match.id
        ? (
          <Button
            small
            label={match.reasons.includes("missing_series")
              ? t("Review series")
              : t("Review parent")}
            disabled={p.locked}
            press={() => p.openParent(match.review_id)}
          />
        )
        : null}
    </View>
  );
}
