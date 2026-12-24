import { computed, Scroll, signal, Text, untracked, View } from "nsh";
import { describe } from "../../../api/client";
import type { ItemField } from "../../../api/editor";
import { Tap } from "../../../components/Controls";
import { Icon } from "../../../components/Icon";
import { Retry } from "../../../components/Retry";
import { compact, ink, row, type } from "../../../theme";
import { Field, Notice } from "../parts";
import { type Drafts, shown } from "./drafts";

const labels: Record<string, string> = {
  title: "Title",
  sort_title: "Sort title",
  original_title: "Original title",
  original_language: "Original language",
  year: "Year",
  release_date: "Release date",
  overview: "Description",
  tagline: "Tagline",
  content_rating: "Age rating",
  genres: "Genres",
  keywords: "Keywords",
  album_type: "Release type",
  label: "Record label",
};
const hints: Record<string, string> = {
  release_date: "Year, month and day: 2026-12-22",
  original_language: "A language code, such as ja",
  genres: "Separate genres with commas",
  keywords: "Separate keywords with commas",
  sort_title: "Lists put the item in order by this",
};
const sources: Record<string, string> = {
  edit: "Changed by hand",
  nfo: "From the NFO file",
  file: "From the file",
  none: "Not known",
};
/** The order of the fields that people change; the others fold away. */
const everyday = [
  "title",
  "overview",
  "release_date",
  "year",
  "genres",
  "content_rating",
  "tagline",
  "album_type",
  "label",
];
const wide = ["title", "overview", "tagline", "genres", "keywords"];
const moreOpen = signal(false);

export function Details(p: { id: string; drafts: Drafts; save: () => void; busy: boolean }) {
  const id = untracked(() => p.id), drafts = untracked(() => p.drafts);
  const error = signal("");
  const load = () => {
    error.set("");
    drafts.load(id).catch((e) => error.set(describe(e)));
  };
  // A draft keeps the item it was typed for.
  if (!untracked(() => drafts.item(id))) load();
  const fields = computed(() => drafts.item(id)?.fields ?? []);
  const main = computed(() =>
    everyday.flatMap((name) => fields().find((f) => f.name === name) ?? [])
  );
  const rest = computed(() => fields().filter((f) => !everyday.includes(f.name)));
  const folded = computed(() => rest().length > 0);
  const note = (f: ItemField) =>
    drafts.resetting(id, f.name)
      ? "Follows the catalog again after you save"
      : f.source === "provider"
      ? "From " + (f.provider ?? "the catalog")
      : sources[f.source] ?? "";
  const field = (f: () => ItemField) => (
    <View
      style={{
        width: compact() || wide.includes(f().name) ? "100%" : "47%",
        flexGrow: 1,
        gap: 6,
      }}
    >
      <Field
        id={"edit-" + f().name}
        label={labels[f().name] ?? f().name}
        value={drafts.value(id, f())}
        change={(text) => drafts.type(id, f().name, text)}
        lines={f().name === "overview" ? 5 : undefined}
        disabled={p.busy}
        error={drafts.problems(id)[f().name]}
        submit={p.save}
      />
      <View style={[row, { gap: 10, minHeight: 20 }]}>
        <Text style={[type.meta, { fontSize: 12, flex: 1, numberOfLines: 2 }]}>
          {[
            note(f()),
            f().edited && !drafts.resetting(id, f().name)
              ? "the catalog says: " + (shown(f().reset_value) || "nothing")
              : hints[f().name],
          ].filter(Boolean).join("  ·  ")}
        </Text>
        {f().edited && !drafts.resetting(id, f().name)
          ? (
            <Tap
              id={"reset-" + f().name}
              label={"Back to the catalog: " + (labels[f().name] ?? f().name)}
              press={() => drafts.reset(id, f())}
              style={{ minHeight: 28, justifyContent: "center", paddingHorizontal: 6 }}
            >
              <Text style={[type.label, { fontSize: 12, color: ink.accent }]}>
                Back to the catalog
              </Text>
            </Tap>
          )
          : null}
      </View>
    </View>
  );
  const group = [row, { flexWrap: "wrap", alignItems: "flex-start", gap: 16 }] as const;
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 18 }}>
      {error()
        ? (
          <Notice
            id="edit-fields-error"
            tone="poor"
            text={"Could not load the details. " + error()}
            action={<Retry small label="Retry" press={load} />}
          />
        )
        : !drafts.item(id)
        ? <Text style={type.meta}>Loading…</Text>
        : !fields().length
        ? <Notice text="The server has no editable details for this item." />
        : null}
      <View style={group}>
        <Each of={main()} key={(f) => f.name}>{field}</Each>
      </View>
      {folded()
        ? (
          <Tap
            id="edit-more"
            label={moreOpen() ? "Fewer fields" : "More fields"}
            press={() => moreOpen.set(!moreOpen())}
            style={[row, { gap: 8, minHeight: 36, alignSelf: "flex-start", paddingRight: 10 }]}
          >
            <View style={{ transform: [{ rotate: moreOpen() ? "90deg" : "0deg" }] }}>
              <Icon name="right" size={13} color={ink.accent} />
            </View>
            <Text style={[type.label, { fontSize: 13 }]}>More fields</Text>
            <Text style={[type.meta, { fontSize: 12, numberOfLines: 1, flexShrink: 1 }]}>
              {rest().map((f) => labels[f.name] ?? f.name).join(", ")}
            </Text>
          </Tap>
        )
        : null}
      {moreOpen() && folded()
        ? (
          <View style={group}>
            <Each of={rest()} key={(f) => f.name}>{field}</Each>
          </View>
        )
        : null}
    </Scroll>
  );
}
