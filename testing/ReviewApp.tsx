// The review of a film whose match is in doubt, and of one without a match.
import { mount, signal, Text, View } from "nsh";
import { restore } from "../api/client";
import type { ReviewRow } from "../api/libraryReview";
import { Button } from "../components/Controls";
import { ReviewEditor } from "../pages/admin/Metadata";
import { fill, ink, type } from "../theme";

const row = (extra: Partial<ReviewRow>): ReviewRow => ({
  id: "00000001-0000-4000-8000-000000000001",
  title: "Harbor",
  kind: "movie",
  year: 2009,
  files: 1,
  candidates: [],
  candidates_pending: false,
  absolute_order: false,
  duplicates: [],
  enabled: true,
  evidence: "Harbor (2009)",
  has_lookup: true,
  parsed: { title: "Harbour", year: 2009, episodes: [] },
  reason: "sidecar_conflict",
  reason_text: "A sidecar file disagrees with the file or folder name.",
  sidecars: [],
  state: "ready",
  status: "pending",
  version: "1",
  ...extra,
});
const items = {
  doubt: row({ entity_id: "00000002-0000-4000-8000-000000000001" }),
  unmatched: row({
    state: "needs_selection",
    reason: "needs_selection",
    reason_text: "Several records could fit. Pick one.",
    candidates: ["Harbor", "Harbor Lights"].map((title, n) => ({
      choice: "00000003-0000-4000-8000-00000000000" + n,
      kind: "movie",
      title,
      year: 2009 + n,
      sure: false,
      why: [],
      details_pending: false,
    })),
  }),
};
const open = signal<ReviewRow | undefined>(undefined);
const said = signal("");
const ready = signal(false);
void restore().then(() => ready.set(true));
mount(() => (
  <View style={[fill, { backgroundColor: ink.page, padding: 20, gap: 10 }]}>
    <Text style={type.body}>{said()}</Text>
    <Each of={ready() ? Object.entries(items) : []} key={([name]) => name}>
      {(pair) => (
        <Button
          id={"open-" + pair()[0]}
          label={pair()[0]}
          press={() => open.set(pair()[1])}
        />
      )}
    </Each>
    <Each of={open() ? [open()!] : []} key={(item) => item.state ?? ""}>
      {(item) => (
        <ReviewEditor
          library="films"
          item={item()}
          openParent={() => {}}
          close={() => open.set(undefined)}
          reload={() => {}}
          done={(text) => {
            said.set(text);
            open.set(undefined);
          }}
        />
      )}
    </Each>
  </View>
));
