import { computed, Picker, Scroll, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../../../i18n";
import { describe } from "../../../api/client";
import * as editor from "../../../api/editor";
import { live } from "../../../api/live";
import { ArtView, Button, Tap } from "../../../components/Controls";
import { count, languageName } from "../../../library";
import { center, ink, radius, row, type } from "../../../theme";
import { Choices, Notice, Pending } from "../parts";

const slotNames: Record<string, string> = {
  poster: later("Poster"),
  backdrop: later("Backdrop"),
  logo: later("Logo"),
  still: later("Picture"),
};
const slotName = (slot: string, kind: string) =>
  slot === "poster" && kind === "album"
    ? t("Cover")
    : slot === "poster" && kind === "artist"
    ? t("Photo")
    : said(slotNames[slot]) ?? slot;
const squares = ["album", "artist", "track"];
const first = 8;
/** The kind of picture that was open last: the next item opens with it. */
const lastSlot = signal("poster");

export function Artwork(p: { id: string; kind: string; changed: () => void }) {
  const id = untracked(() => p.id);
  const language = signal("all");
  const limit = signal(first);
  const data = live(() =>
    editor.itemArtwork(id, {
      language: untracked(language) === "all" ? undefined : untracked(language),
      limit: untracked(limit),
    })
  );
  const busy = signal(false);
  const error = signal("");
  // The address stays the same when the picture changes.
  const version = signal(0);
  const slots = computed(() => data.data()?.slots ?? []);
  const slot = computed(() => slots().find((s) => s.slot === lastSlot()) ?? slots()[0]);
  const ready = computed(() => !!slot());
  const pictures = computed(() =>
    (data.data()?.pictures ?? []).filter((x) => x.slot === slot()?.slot)
  );
  const total = () => slot()?.total ?? 0;
  function show(change: () => void) {
    change();
    void data.refresh();
  }
  async function change(run: () => Promise<unknown>) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await run();
      await data.refresh();
      version.update((v) => v + 1);
      p.changed();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  const upload = () =>
    change(async () => {
      const [picked] = await Picker.pickFiles({
        maxSize: 15 * 1024 * 1024,
        filters: [{ name: t("Pictures"), extensions: ["jpg", "jpeg", "png", "webp"] }],
      });
      if (!picked) return;
      if (!picked.file) throw new Error(t("That picture is larger than 15 MB."));
      await editor.uploadArtwork(id, untracked(slot)!.slot, picked.file);
    });
  const wide = () => ["backdrop", "still"].includes(slot()?.slot ?? "");
  const logo = () => slot()?.slot === "logo";
  const size = () => wide() ? 230 : logo() ? 190 : 156;
  const ratio = () => wide() ? 16 / 9 : logo() ? 2 : squares.includes(p.kind) ? 1 : 2 / 3;
  const languages = computed(() => {
    const all = slot()?.languages ?? [];
    return [
      { id: "all", label: t("All") },
      ...all.filter((l) => !l.language).map((l) => ({
        id: "none",
        label: t("No text {count}", { count: l.count }),
      })),
      ...all.filter((l) => l.language).sort((a, b) => b.count - a.count).slice(0, 6).map((l) => ({
        id: l.language!,
        label: languageName(l.language!) + " " + l.count,
      })),
    ];
  });
  const choosable = computed(() => languages().length > 2);
  return (
    <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 18 }}>
      <Pending live={data} id="edit-artwork" what={t("the artwork")} />
      {error() ? <Notice tone="poor" text={error()} /> : null}
      {ready()
        ? (
          <>
            <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
              <Choices
                id="artwork-slot"
                name={t("Kind of picture")}
                items={slots().map((s) => ({
                  id: s.slot,
                  label: slotName(s.slot, p.kind) + (s.total ? " " + count(s.total) : ""),
                }))}
                value={slot()!.slot}
                choose={(v) =>
                  show(() => {
                    lastSlot.set(v);
                    language.set("all");
                    limit.set(first);
                  })}
              />
              <View style={{ flex: 1 }} />
              {slot()!.state !== "automatic"
                ? (
                  <Button
                    small
                    id={"automatic-" + slot()!.slot}
                    label={t("Choose automatically")}
                    disabled={busy()}
                    press={() =>
                      void change(() => editor.automaticArtwork(id, untracked(slot)!.slot))}
                  />
                )
                : null}
              <Button
                small
                id={"upload-" + slot()!.slot}
                label={busy() ? t("Saving…") : t("Upload a picture")}
                disabled={busy()}
                press={() => void upload()}
              />
            </View>
            {choosable()
              ? (
                <Choices
                  id="artwork-language"
                  name={t("Language of the text")}
                  items={languages()}
                  value={language()}
                  choose={(v) =>
                    show(() => {
                      language.set(v);
                      limit.set(first);
                    })}
                />
              )
              : null}
            <View
              style={[row, {
                gap: 14,
                rowGap: 18,
                flexWrap: "wrap",
                alignItems: "flex-start",
                opacity: busy() ? 0.6 : 1,
              }]}
            >
              {!pictures().some((x) => x.in_use) && language() === "all"
                ? (
                  <Tile
                    label={slot()!.state === "upload" ? t("Your own picture") : t("In use")}
                    width={size()}
                    ratio={ratio()}
                    src={slot()!.url + (version() ? "&r=" + version() : "")}
                    contain={logo()}
                    selected
                  />
                )
                : null}
              <Each of={pictures()} key={(x) => x.id}>
                {(x) => (
                  <Tile
                    id={"picture-" + x().id}
                    label={x().in_use
                      ? slot()!.state === "chosen" ? t("Chosen by hand") : t("In use")
                      : [x().language ? languageName(x().language!) : t("No text"), x().source]
                        .join(
                          " · ",
                        )}
                    detail={[
                      x().votes ? "★ " + (x().score ?? 0).toFixed(1) + " (" + x().votes + ")" : "",
                      x().width && x().height ? x().width + " × " + x().height : "",
                    ].filter(Boolean).join("  ·  ")}
                    width={size()}
                    ratio={ratio()}
                    src={x().preview}
                    contain={logo()}
                    selected={x().in_use}
                    press={() => void change(() => editor.chooseArtwork(id, x().slot, x().id))}
                  />
                )}
              </Each>
            </View>
            {total() > pictures().length
              ? (
                <View style={[row, { gap: 12 }]}>
                  <Button
                    small
                    id="artwork-more"
                    label={t("Show more")}
                    disabled={data.loading()}
                    press={() => show(() => limit.update((n) => n + 24))}
                  />
                  <Text style={type.meta}>
                    {t("{pictures} of {total}", {
                      pictures: pictures().length,
                      total: count(total()),
                    })}
                  </Text>
                </View>
              )
              : !total()
              ? <Text style={type.meta}>{t("The catalog has no other picture of this kind.")}</Text>
              : null}
          </>
        )
        : null}
    </Scroll>
  );
}

function Tile(p: {
  id?: string;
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
    <Tap
      id={p.id}
      label={p.selected
        ? t("In use: {value}", { value: [p.label, p.detail].filter(Boolean).join(", ") })
        : t("Use the picture: {value}", { value: [p.label, p.detail].filter(Boolean).join(", ") })}
      selected={p.selected}
      press={() => {
        if (!p.selected) p.press?.();
      }}
      hover={{ opacity: p.selected ? 1 : 0.8 }}
      style={{ width: p.width, gap: 6, borderRadius: radius.button }}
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
          fallback={t("No picture")}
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
      {p.detail
        ? <Text style={[type.meta, { fontSize: 11, numberOfLines: 1 }]}>{p.detail}</Text>
        : null}
    </Tap>
  );
}
