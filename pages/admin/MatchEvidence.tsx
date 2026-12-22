import { Text, View } from "nsh";
import { Button } from "../../components/Controls";
import type { MatchAssessment } from "../../api/libraryReview";
import { ink, radius, row, type } from "../../theme";
import { named, type Tone } from "./format";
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
