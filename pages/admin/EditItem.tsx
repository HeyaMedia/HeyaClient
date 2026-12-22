// Corrects an item from its own page: its texts, dates and genres, and the
// pictures it shows. Only an administrator sees the button. The server checks
// the role again.
import { Picker, Scroll, signal, Text, untracked, View } from "nsh";
import { describe } from "../../api/client";
import * as editor from "../../api/editor";
import { adminActivityStatus } from "../../api/events";
import { live } from "../../api/live";
import { ArtView, Button, Circle } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { center, compact, ink, radius, row, type } from "../../theme";
import { ItemFiles } from "./Matching";
import { Choices, Field, Notice, Pending } from "./parts";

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
const slotNames: Record<string, string> = {
  poster: "Poster",
  backdrop: "Background",
  logo: "Logo",
  still: "Picture",
};
const sources: Record<string, string> = {
  edit: "Edited here",
  nfo: "From the NFO file",
  file: "From the file",
  none: "Not known",
};
const shown = (value: unknown) =>
  Array.isArray(value) ? value.join(", ") : value == null ? "" : String(value);
/** The kind of library that holds an item. */
const family = (kind: string) =>
  ["album", "artist", "track"].includes(kind)
    ? "music"
    : ["season", "episode", "series"].includes(kind)
    ? "tv"
    : kind;
const slotName = (slot: string, kind: string) =>
  slot === "poster" && kind === "album"
    ? "Cover"
    : slot === "poster" && kind === "artist"
    ? "Photo"
    : slotNames[slot] ?? slot;

export function EditItemButton(p: { id: string; title: string; kind: string; round?: boolean }) {
  const open = signal(false);
  return (
    <>
      {adminActivityStatus() !== "idle"
        ? p.round
          ? (
            <Circle
              filled
              id="edit-item"
              icon="edit"
              label="Edit details and artwork"
              press={() => open.set(true)}
            />
          )
          : (
            <Button
              small
              id="edit-item"
              icon="edit"
              label="Edit"
              press={() => open.set(true)}
            />
          )
        : null}
      {open()
        ? <EditItem id={p.id} title={p.title} kind={p.kind} close={() => open.set(false)} />
        : null}
    </>
  );
}

export function EditItem(p: { id: string; title: string; kind: string; close: () => void }) {
  const tab = signal("details");
  const data = live(() => editor.itemFields(untracked(() => p.id)));
  return (
    <Modal
      form
      tall
      label={"Edit " + p.title}
      title={p.title}
      eyebrow="Edit"
      width={860}
      closeId="close-edit"
      close={p.close}
    >
      <View style={{ paddingHorizontal: 20, paddingTop: 16 }}>
        <Choices
          id="edit-tab"
          items={[
            { id: "details", label: "Details" },
            { id: "artwork", label: "Artwork" },
            { id: "files", label: "Files" },
          ]}
          value={tab()}
          choose={(id) => tab.set(id)}
        />
      </View>
      {/* Both stay in place, so a look at the artwork keeps unsaved texts. */}
      <View
        style={{
          flex: 1,
          minHeight: 0,
          flexDirection: "column",
          display: tab() === "details" ? "flex" : "none",
        }}
      >
        <Details data={data} id={p.id} close={p.close} />
      </View>
      {tab() === "artwork" ? <Artwork id={p.id} kind={p.kind} /> : null}
      {tab() === "files" && data.data()
        ? <ItemFiles library={data.data()!.library_id} id={p.id} kind={family(p.kind)} />
        : null}
    </Modal>
  );
}

type Fields = ReturnType<typeof live<editor.ItemFields>>;

function Details(p: { id: string; data: Fields; close: () => void }) {
  const data = untracked(() => p.data);
  const draft = signal<Record<string, string>>({});
  const resets = signal<string[]>([]);
  const error = signal("");
  const busy = signal(false);
  const changes = () => {
    const fields: Record<string, unknown> = {};
    for (const f of data.data()?.fields ?? []) {
      if (resets().includes(f.name)) fields[f.name] = null;
      const text = draft()[f.name];
      if (text === undefined || text.trim() === shown(f.value)) continue;
      const value = text.trim();
      fields[f.name] = !value
        ? null
        : f.name === "genres" || f.name === "keywords"
        ? value.split(",").map((g) => g.trim()).filter(Boolean)
        : f.name === "year"
        ? Number(value)
        : value;
    }
    return fields;
  };
  const badYear = () => {
    const year = changes().year;
    return year != null && !(Number.isInteger(year) && Number(year) > 0 && Number(year) < 10000);
  };
  const badDate = () => {
    const date = changes().release_date;
    return typeof date === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(date);
  };
  const count = () => Object.keys(changes()).length;
  async function save() {
    if (untracked(busy) || !untracked(count) || untracked(badYear) || untracked(badDate)) return;
    busy.set(true);
    error.set("");
    try {
      await editor.saveFields(p.id, untracked(changes));
      notify("Saved. Scans and refreshes keep your changes.", { tone: "good" });
      p.close();
    } catch (e) {
      error.set(describe(e));
      busy.set(false);
    }
  }
  function type_(name: string, text: string) {
    resets.update((list) => list.filter((n) => n !== name));
    draft.update((d) => ({ ...d, [name]: text }));
  }
  function reset(f: editor.ItemField) {
    draft.update((d) => ({ ...d, [f.name]: shown(f.reset_value) }));
    resets.update((list) => [...list.filter((n) => n !== f.name), f.name]);
  }
  const note = (f: editor.ItemField) =>
    resets().includes(f.name)
      ? "Follows the catalog again after you save"
      : f.source === "provider"
      ? "From " + (f.provider ?? "the catalog")
      : sources[f.source] ?? "";
  return (
    <>
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 18 }}>
        <Pending live={data} id="edit-fields" what="the details" />
        {data.data() && !data.data()!.fields.length
          ? <Notice text="The server has no editable details for this item." />
          : null}
        <View style={[row, { flexWrap: "wrap", alignItems: "flex-start", gap: 18 }]}>
          <Each of={data.data()?.fields ?? []} key={(f) => f.name}>
            {(f) => (
              <View
                style={{
                  width: compact() ||
                      ["title", "overview", "tagline", "genres", "keywords"].includes(f().name)
                    ? "100%"
                    : "47%",
                  flexGrow: 1,
                  gap: 6,
                }}
              >
                <Field
                  id={"edit-" + f().name}
                  label={labels[f().name] ?? f().name}
                  value={draft()[f().name] ?? shown(f().value)}
                  change={(text) => type_(f().name, text)}
                  lines={f().name === "overview" ? 5 : undefined}
                  disabled={busy()}
                  error={f().name === "year" && badYear()
                    ? "Enter a year"
                    : f().name === "release_date" && badDate()
                    ? hints.release_date
                    : undefined}
                  submit={() => void save()}
                />
                <View style={[row, { gap: 10, minHeight: 20 }]}>
                  <Text style={[type.meta, { fontSize: 12, flex: 1 }]}>
                    {[note(f()), hints[f().name]].filter(Boolean).join("  ·  ")}
                  </Text>
                  {f().edited && !resets().includes(f().name)
                    ? (
                      <Text
                        role="button"
                        testID={"reset-" + f().name}
                        accessibilityLabel={"Reset " + (labels[f().name] ?? f().name)}
                        focusable
                        onPress={() => reset(f())}
                        style={[type.label, { fontSize: 12, color: ink.accent, cursor: "pointer" }]}
                      >
                        Reset
                      </Text>
                    )
                    : null}
                </View>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
      <View
        style={[row, {
          gap: 10,
          padding: 16,
          paddingHorizontal: 20,
          borderTopWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Text style={[type.meta, { flex: 1, color: error() ? ink.poor : ink.secondary }]}>
          {error() ||
            (count()
              ? count() + (count() === 1 ? " change" : " changes")
              : "Only this server uses your changes.")}
        </Text>
        <Button small label="Cancel" press={p.close} />
        <Button
          small
          primary
          id="save-edit"
          label={busy() ? "Saving…" : "Save"}
          disabled={busy() || !count() || badYear() || badDate()}
          press={() => void save()}
        />
      </View>
    </>
  );
}

function Artwork(p: { id: string; kind: string }) {
  const data = live(() => editor.itemArtwork(p.id));
  const busy = signal("");
  const error = signal("");
  // The address stays the same when the picture changes.
  const version = signal(0);
  async function change(slot: string, run: () => Promise<unknown>) {
    if (untracked(busy)) return;
    busy.set(slot);
    error.set("");
    try {
      await run();
      await data.refresh();
      version.update((v) => v + 1);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set("");
    }
  }
  const upload = (slot: string) =>
    change(slot, async () => {
      const [picked] = await Picker.pickFiles({
        maxSize: 15 * 1024 * 1024,
        filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }],
      });
      if (!picked) return;
      if (!picked.file) throw new Error("That picture is larger than 15 MB.");
      await editor.uploadArtwork(p.id, slot, picked.file);
    });
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 28 }}>
      <Pending live={data} id="edit-artwork" what="the artwork" />
      {error() ? <Notice tone="poor" text={error()} /> : null}
      <Each of={data.data()?.slots ?? []} key={(s) => s.slot}>
        {(s) => {
          const wide = () => s().slot === "backdrop" || s().slot === "still";
          const pictures = () => (data.data()?.pictures ?? []).filter((x) => x.slot === s().slot);
          const width = () => wide() ? 224 : s().slot === "logo" ? 176 : 116;
          const ratio = () =>
            wide() ? 16 / 9 : s().slot === "logo" ? 2 : squares.includes(p.kind) ? 1 : 2 / 3;
          return (
            <View style={{ gap: 12, opacity: busy() === s().slot ? 0.6 : 1 }}>
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
                  <Text style={type.title}>{slotName(s().slot, p.kind)}</Text>
                  <Text style={[type.meta, { fontSize: 12.5 }]}>
                    {s().state === "upload"
                      ? "Your own picture"
                      : s().state === "chosen"
                      ? "Chosen by hand"
                      : "Chosen automatically"}
                  </Text>
                </View>
                {s().state !== "automatic"
                  ? (
                    <Button
                      small
                      id={"automatic-" + s().slot}
                      label="Choose automatically"
                      disabled={!!busy()}
                      press={() =>
                        void change(s().slot, () => editor.automaticArtwork(p.id, s().slot))}
                    />
                  )
                  : null}
                <Button
                  small
                  id={"upload-" + s().slot}
                  label={busy() === s().slot ? "Saving…" : "Upload a picture"}
                  disabled={!!busy()}
                  press={() => void upload(s().slot)}
                />
              </View>
              <View style={[row, { gap: 12, flexWrap: "wrap", alignItems: "flex-start" }]}>
                {!pictures().some((x) => x.selected)
                  ? (
                    <Tile
                      label="In use"
                      width={width()}
                      ratio={ratio()}
                      src={s().url + (version() ? "&r=" + version() : "")}
                      contain={s().slot === "logo"}
                      selected
                    />
                  )
                  : null}
                <Each of={pictures()} key={(x) => x.id}>
                  {(x) => (
                    <Tile
                      label={[x().source, x().language?.toUpperCase()].filter(Boolean).join(" · ")}
                      detail={x().width && x().height ? x().width + " × " + x().height : undefined}
                      width={width()}
                      ratio={ratio()}
                      src={x().preview}
                      contain={s().slot === "logo"}
                      selected={x().selected}
                      press={() =>
                        void change(
                          s().slot,
                          () => editor.chooseArtwork(p.id, s().slot, x().id),
                        )}
                    />
                  )}
                </Each>
              </View>
            </View>
          );
        }}
      </Each>
    </Scroll>
  );
}
const squares = ["album", "artist", "track"];

function Tile(p: {
  label: string;
  detail?: string;
  src: string;
  width: number;
  ratio: number;
  contain?: boolean;
  selected: boolean;
  press?: () => void;
}) {
  return (
    <View
      role={p.press ? "button" : undefined}
      focusable={!!p.press}
      accessibilityLabel={(p.selected ? "In use: " : "Use picture from ") + p.label}
      onPress={p.press && !p.selected ? p.press : undefined}
      hoverStyle={p.press && !p.selected ? { opacity: 0.8 } : undefined}
      style={{ width: p.width, gap: 6, cursor: p.press && !p.selected ? "pointer" : "default" }}
    >
      <View
        style={[center, {
          width: p.width,
          height: p.width / p.ratio,
          borderRadius: radius.button,
          backgroundColor: ink.raised,
          borderWidth: 2,
          borderColor: p.selected ? ink.accent : ink.clear,
          overflow: "hidden",
        }]}
      >
        <ArtView
          src={p.src}
          fit={p.contain ? "contain" : "cover"}
          radius={radius.button - 2}
          fallback="No picture"
        />
      </View>
      <Text
        style={[type.meta, {
          fontSize: 12,
          numberOfLines: 1,
          color: p.selected ? ink.accent : ink.secondary,
        }]}
      >
        {p.label}
      </Text>
      {p.detail ? <Text style={[type.mono, { fontSize: 10 }]}>{p.detail}</Text> : null}
    </View>
  );
}
