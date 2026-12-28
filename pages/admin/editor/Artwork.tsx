import { Canvas, computed, Picker, Scroll, signal, Text, untracked, View } from "nsh";
import { later, number, said, t } from "../../../i18n";
import { describe } from "../../../api/client";
import * as editor from "../../../api/editor";
import { live } from "../../../api/live";
import { ArtView, Button, Tap } from "../../../components/Controls";
import { count, languageName } from "../../../library";
import { center, fill, ink, radius, rounding, row, type } from "../../../theme";
import { providerName } from "../providers";
import { Choices, Notice, Pending } from "../parts";

const slotNames: Record<string, string> = {
  poster: later("Poster"),
  backdrop: later("Backdrop"),
  logo: later("Logo"),
  still: later("Picture"),
  cutout: later("Cut-out"),
  clearart: later("Clear art"),
  banner: later("Banner", "a kind of picture"),
  wide: later("Wide picture"),
};
const slotName = (slot: string, kind: string) =>
  slot === "poster" && kind === "album"
    ? t("Cover")
    : slot === "poster" && kind === "artist"
    ? t("Photo")
    : said(slotNames[slot]) ?? slot;
const squares = ["album", "artist", "track"];
/** The shape and the width of a tile, for the kinds that are not posters. */
const shapes: Record<string, { ratio: number; width: number }> = {
  backdrop: { ratio: 16 / 9, width: 230 },
  still: { ratio: 16 / 9, width: 230 },
  wide: { ratio: 16 / 9, width: 230 },
  clearart: { ratio: 16 / 9, width: 230 },
  logo: { ratio: 2, width: 190 },
  cutout: { ratio: 1, width: 156 },
  banner: { ratio: 5.4, width: 324 },
};
/** Kinds with a see-through ground. */
const clear = ["logo", "cutout", "clearart"];
/** Kinds that many artists have no picture of. */
const added = ["cutout", "clearart", "banner", "wide"];
/** The server takes at most this many backdrops. */
const mostBackdrops = 24;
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
  const shape = () => shapes[slot()?.slot ?? ""];
  const size = () => shape()?.width ?? 156;
  const ratio = () => shape()?.ratio ?? (squares.includes(p.kind) ? 1 : 2 / 3);
  const seeThrough = () => clear.includes(slot()?.slot ?? "");
  /** Only an artist's page changes its backdrop. A server with cut-outs takes several. */
  const turns = computed(() =>
    p.kind === "artist" && slot()?.slot === "backdrop" && slots().some((s) => s.slot === "cutout")
  );
  /** The backdrops that somebody ticked, in their order. Without any, all of them take turns. */
  const ticked = computed(() => (turns() && (slot() as { chosen?: string[] }).chosen) || []);
  const choose = (picture: string) =>
    change(() =>
      untracked(ticked).length
        ? editor.chooseBackdrops(
          id,
          [picture, ...untracked(ticked).filter((x) => x !== picture)].slice(0, mostBackdrops),
        )
        : editor.chooseArtwork(id, untracked(slot)!.slot, picture)
    );
  function tick(picture: string) {
    const before = untracked(ticked);
    const own = untracked(slot)!.state === "upload" && !before.length ? ["upload"] : [];
    const after = before.includes(picture)
      ? before.filter((x) => x !== picture)
      : [...own, ...before, picture];
    void change(() =>
      after.length ? editor.chooseBackdrops(id, after) : editor.automaticArtwork(id, "backdrop")
    );
  }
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
            {turns() && total() > 1
              ? (
                <Text style={type.meta}>
                  {ticked().length
                    ? t("The ticked backdrops take turns on the artist's page, in this order.")
                    : t("All backdrops take turns on the artist's page. Tick those that you want.")}
                </Text>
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
              {!pictures().some((x) => x.in_use) && language() === "all" &&
                  (total() > 0 || slot()!.state !== "automatic" || !added.includes(slot()!.slot))
                ? (
                  <Tile
                    label={slot()!.state === "upload" ? t("Your own picture") : t("In use")}
                    width={size()}
                    ratio={ratio()}
                    src={slot()!.url + (version() ? "&r=" + version() : "")}
                    contain={seeThrough()}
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
                      : x().language
                      ? languageName(x().language!)
                      : x().source === "file"
                      ? ""
                      : t("No text")}
                    source={x().source === "file" ? t("Your own file") : providerName(x().source)}
                    detail={[
                      (x() as { file?: string }).file,
                      x().votes ? "★ " + number(x().score ?? 0, 1) + " (" + x().votes + ")" : "",
                      x().width && x().height ? x().width + " × " + x().height : "",
                    ].filter(Boolean).join("  ·  ")}
                    width={size()}
                    ratio={ratio()}
                    src={x().preview}
                    contain={seeThrough()}
                    selected={x().in_use}
                    press={() => void choose(x().id)}
                    turn={turns() ? ticked().indexOf(x().id) + 1 : undefined}
                    full={ticked().length >= mostBackdrops}
                    tick={() => tick(x().id)}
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
              ? (
                <Text style={type.meta}>
                  {slot()!.state === "automatic" && added.includes(slot()!.slot)
                    ? t("There is no picture of this kind yet. You can upload one.")
                    : t("The catalog has no other picture of this kind.")}
                </Text>
              )
              : null}
          </>
        )
        : null}
    </Scroll>
  );
}

/** A chequered ground in middle tones: white and black pictures both stand out from it. */
function Ground() {
  return (
    <Canvas
      style={[fill, { pointerEvents: "none" }]}
      draw={(cx, { width, height }) => {
        const side = 10;
        cx.fillStyle = "#6E6E78";
        cx.fillRect(0, 0, width, height);
        cx.fillStyle = "#8A8A94";
        for (let y = 0; y * side < height; y++) {
          for (let x = y % 2; x * side < width; x += 2) {
            cx.fillRect(x * side, y * side, side, side);
          }
        }
      }}
    />
  );
}

function Tile(p: {
  id?: string;
  label: string;
  /** Where the picture comes from. */
  source?: string;
  detail?: string;
  src: string;
  width: number;
  ratio: number;
  contain?: boolean;
  selected: boolean;
  press?: () => void;
  /** Its place among the backdrops that take turns, from 1. 0 is not ticked. */
  turn?: number;
  /** No other backdrop can be ticked. */
  full?: boolean;
  tick?: () => void;
}) {
  const about = () => [p.label, p.source, p.detail].filter(Boolean).join(", ");
  return (
    <View style={{ width: p.width }}>
      <Tap
        id={p.id}
        label={p.selected
          ? t("In use: {value}", { value: about() })
          : t("Use the picture: {value}", { value: about() })}
        selected={p.selected}
        press={() => {
          if (!p.selected) p.press?.();
        }}
        hover={{ opacity: p.selected ? 1 : 0.8 }}
        style={{ width: p.width, gap: 6, ...rounding.button }}
      >
        <View
          style={[center, {
            width: p.width,
            height: p.width / p.ratio,
            ...rounding.button,
            backgroundColor: ink.raised,
            borderWidth: 2,
            borderColor: p.selected ? ink.accent : ink.clear,
            overflow: "hidden",
          }]}
        >
          {p.contain ? <Ground /> : null}
          <ArtView
            transparent={p.contain}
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
          {[p.label, p.source].filter(Boolean).join(" · ")}
        </Text>
        {p.detail
          ? <Text style={[type.meta, { fontSize: 11, numberOfLines: 1 }]}>{p.detail}</Text>
          : null}
      </Tap>
      {p.turn === undefined ? null : (
        <Tap
          id={"turn-" + p.id}
          selected={p.turn > 0}
          disabled={!p.turn && p.full}
          label={p.turn
            ? t("Takes turns as number {n}: {value}", { n: p.turn, value: about() })
            : t("Let this backdrop take turns: {value}", { value: about() })}
          press={() => p.tick?.()}
          hover={{ opacity: 0.85 }}
          style={[center, {
            position: "absolute",
            top: 8,
            right: 8,
            width: 30,
            height: 30,
            borderRadius: 15,
            borderWidth: 2,
            borderColor: p.turn ? ink.primary : "#FFFFFFB0",
            backgroundColor: p.turn ? ink.primary : "#00000080",
          }]}
        >
          {p.turn
            ? <Text style={[type.label, { color: ink.onPrimary }]}>{number(p.turn)}</Text>
            : null}
        </Tap>
      )}
    </View>
  );
}
