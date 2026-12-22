import { Text, View } from "nsh";
import { Button } from "../../components/Controls";
import type { MatchAssessment } from "../../api/libraryReview";
import { ink, radius, row, type } from "../../theme";
import type { Schema } from "../../api/client";
import type { Hit } from "../../api/types";
import { named, plural, type Tone } from "./format";
import { Badge } from "./parts";

const confidence: Record<MatchAssessment["confidence"], { label: string; tone: Tone }> = {
  conflicting: { label: "Evidence disagrees", tone: "poor" },
  verified_ids: { label: "Verified by ID", tone: "good" },
  supported: { label: "Supporting evidence", tone: "good" },
  position_only: { label: "Number only", tone: "fair" },
  unverified: { label: "Unverified match", tone: "fair" },
  unmatched: { label: "No match", tone: "quiet" },
};

const reasons: Record<MatchAssessment["reasons"][number], string> = {
  missing_series: "The series needs a match.",
  missing_parent: "The parent record needs a match.",
  no_lookup: "No lookup has run.",
  no_candidate: "The lookup found no candidates.",
  needs_selection: "Compare the candidates before choosing a match.",
  lookup_failed: "The last lookup failed.",
  pending: "The lookup is in progress.",
  manual_choice: "An administrator selected this match.",
  acoustic_fingerprint: "The lookup used the audio fingerprint.",
  fingerprint_available: "An audio fingerprint is available.",
  ignored_musicbrainz_id: "Heya ignored an invalid MusicBrainz ID in the tags.",
  shared_file: "Several episodes share this file. The NFO may describe only the first one.",
  matching_id: "A provider ID agrees.",
  conflicting_id: "A provider ID differs.",
  title_agrees: "The titles agree.",
  embedded_title_agrees: "The embedded title agrees.",
  embedded_title_conflict: "The embedded title differs from the catalog.",
  sidecar_agrees: "The NFO title agrees.",
  sidecar_conflict: "The NFO title differs from the catalog.",
  numbered_slot: "Heya used the episode number.",
  series_order: "Heya used the series order.",
  related_record: "Heya used the parent record.",
  saved_binding: "This item has a saved match.",
  binding_conflict: "The current evidence conflicts with the saved match.",
};

type Evidence = Schema["FingerprintCandidate"]["agreed"][number];
const evidence: Record<string, string> = {
  duration: "length",
  recording_id: "recording ID",
  isrc: "ISRC",
};
const listed = (names: Evidence[]) => names.map((n) => evidence[n] ?? n).join(", ");
/** How far a recording's length is from the file's. */
const offBy = (ms: number | null | undefined) =>
  ms == null ? "" : ms < 1000 ? "same length" : (ms / 1000).toFixed(1) + " s difference";
const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

/** Why a track was matched by its sound. */
function SoundMatch(p: { match: Schema["FingerprintMatch"] }) {
  return (
    <View testID="sound-match" style={{ gap: 3 }}>
      <Text style={type.body}>
        {"Matched by sound  ·  " + Math.round(p.match.score * 100) + "%  ·  " +
          offBy(p.match.duration_difference_ms)}
      </Text>
      {p.match.agreed.length
        ? <Text style={type.meta}>{"Agrees: " + listed(p.match.agreed)}</Text>
        : null}
      {p.match.alternatives
        ? (
          <Text style={type.meta}>
            {plural(p.match.alternatives, "other recording") + " of the same song also fit."}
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
    Math.round(recording.score * 100) + "% sound match",
    recording.duration_ms ? clock(recording.duration_ms) : "",
    offBy(p.compared?.duration_difference_ms),
  ].filter(Boolean);
  return (
    <View style={{ gap: 3 }}>
      {recording.artists?.length
        ? <Text style={type.body}>{recording.artists.join(", ")}</Text>
        : null}
      <Text style={type.meta}>{facts.join("  ·  ")}</Text>
      {albums.length ? <Text style={type.meta}>{"On " + albums.join(", ")}</Text> : null}
      {p.compared?.agreed.length
        ? <Text style={type.meta}>{"Agrees: " + listed(p.compared.agreed)}</Text>
        : null}
      {p.compared?.held.length
        ? (
          <Text style={[type.meta, { color: ink.fair }]}>
            {"Needs a check: " + listed(p.compared.held)}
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
  const badge = confidence[match.confidence];
  const titles = [
    ["Local", match.local_title],
    ["In the file", match.embedded_titles.join(" · ")],
    ["NFO", match.sidecar_titles.join(" · ")],
    ["Displayed", match.display_title],
  ].filter(([, value]) => !!value);
  return (
    <View
      style={{ padding: 14, gap: 10, borderRadius: radius.button, backgroundColor: ink.raised }}
    >
      <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
        <Text style={type.label}>Match evidence</Text>
        <Badge id="match-confidence" label={badge.label} tone={badge.tone} />
        {match.provider_id && !match.downloaded
          ? <Badge label="Details pending" tone="quiet" />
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
            {named(id().scheme) + " · " + (id().local === id().provider
              ? id().local
              : "Local " + id().local + " · Catalog " + id().provider)}
          </Text>
        )}
      </Each>
      {match.fingerprint ? <SoundMatch match={match.fingerprint} /> : null}
      <Text style={type.meta}>{match.reasons.map((r) => reasons[r]).join(" ")}</Text>
      {match.review_id !== match.id
        ? (
          <Button
            small
            label={match.reasons.includes("missing_series") ? "Review series" : "Review parent"}
            disabled={p.locked}
            press={() => p.openParent(match.review_id)}
          />
        )
        : null}
    </View>
  );
}
