// The waiting matches one after the other: your files beside the suggestion, and one press
// for each. The list (MatchQueue.tsx) holds the items and sends the choices.
import {
  cleanup,
  computed,
  effect,
  type JSX,
  keymap,
  Scroll,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { capitals, plural, t } from "../../i18n";
import { fromSay } from "../../i18n/say";
import { hydrate } from "../../api/catalog";
import type { ReviewRow } from "../../api/libraryReview";
import * as matching from "../../api/matching";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { cover } from "../../library";
import type { Art } from "../../model";
import { center, ink, rounding, row, type } from "../../theme";
import { count, named } from "./format";
import { compared, facts, lengthDiffers, songTime } from "./matchParts";
import { narrow } from "./parts";
import { type Samples, samples } from "./sample";

const square = (kind: string) =>
  ["album", "release", "release_group", "artist", "recording", "track"].includes(kind);
/** The facts of the server about a candidate, and which of them speak against it. */
const factsOf = (hit: matching.Candidate) => [
  ...compared(hit).map((text, i) => ({ text, against: !i && lengthDiffers(hit) })),
  ...hit.why.map((text, i) => {
    const say = hit.why_say?.[i];
    return {
      text: fromSay(say, text),
      against: say?.agrees === false || say?.code === "same_title",
    };
  }),
];

/** The picture that Heya shows for the item now, from its files or folder. */
async function pictureOf(item: ReviewRow): Promise<Art | undefined> {
  const model = await hydrate([item.id]);
  const title = model.titlesOn("results")[0];
  return model.albumsOn("results")[0]?.album.cover ?? model.tracksOn("results")[0]?.image ??
    (title && cover(title));
}
interface Known {
  files: matching.LooseFile[];
  total: number;
  picture?: Art;
}

export function MatchRun(p: {
  library: string;
  name: string;
  /** The items without a choice, in the order of the list. */
  items: ReviewRow[];
  /** How many wait, also those that are not loaded. */
  left: number;
  /** The last thing that happened. */
  said: string;
  /** What Undo takes back. */
  undoes?: string;
  /** Another kind of item that waits, such as songs after the albums. */
  then?: { label: string; go: () => void };
  choose: (item: ReviewRow, candidate: matching.Candidate) => void;
  leave: (item: ReviewRow) => void;
  search: (item: ReviewRow) => void;
  undo: () => void;
  /** Loads the next items. */
  more: () => void;
  /** Asks the server again for an item whose suggestions are still being read. */
  again: (item: ReviewRow) => void;
  close: () => void;
}) {
  const skipped = signal<ReadonlySet<string>>(new Set());
  const open = computed(() => p.items.filter((item) => !skipped().has(item.id)));
  const item = computed(() => open()[0]);
  const id = computed(() => item()?.id);
  const picked = signal(0);
  /** The candidates of the item with the songs of each album, once the server has read them. */
  const rich = signal<matching.Candidate[]>([]);
  const hit = computed(() => {
    const plain = item()?.candidates[picked()] ?? item()?.candidates[0];
    return rich().find((c) => c.choice === plain?.choice) ?? plain;
  });
  const sound = samples();
  const wide = computed(() => square(item()?.kind ?? ""));

  const read = new Map<string, Promise<Known>>();
  /** Files and picture of an item. The next one is read ahead. */
  function know(of: ReviewRow) {
    let known = read.get(of.id);
    if (!known) {
      known = Promise.all([
        matching.itemFiles(p.library, of.id).catch(() => undefined),
        pictureOf(of).catch(() => undefined),
      ]).then(([page, picture]) => ({
        files: page?.files ?? [],
        total: page?.total ?? of.files,
        picture,
      }));
      read.set(of.id, known);
    }
    return known;
  }
  const known = signal<Known | undefined>(undefined);
  effect(() => {
    const now = id();
    untracked(() => {
      picked.set(0);
      known.set(undefined);
      sound.stop();
      const [first, second] = untracked(open);
      if (first) {
        void know(first).then((found) => {
          if (now === untracked(id)) known.set(found);
        });
      }
      if (second) void know(second);
      // The server makes a sample when asked, so the next one is ready early.
      for (const  of of[first, second]) if (of?.file_id) sound.prepare(of.file_id);
    });
  });
  effect(() => {
    const now = id();
    rich.set([]);
    if (!now || untracked(item)!.kind !== "album") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const ask = async (left: number) => {
      const found = await matching.withSongs(p.library, now).catch(() => undefined);
      if (over || !found) return;
      rich.set(found.candidates);
      if (left && found.candidates.some((c) => c.details_pending)) {
        timer = setTimeout(() => void ask(left - 1), 1500);
      }
    };
    void ask(5);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  });
  effect(() => {
    if (open().length < 10 && p.items.length < p.left) untracked(() => p.more());
  });
  // The server reads suggestions when somebody asks for them.
  const pending = computed(() =>
    !!item() && !item()!.candidates.length && item()!.candidates_pending
  );
  effect(() => {
    if (!pending()) return;
    const now = untracked(item)!;
    const told = matching.tellsSuggestions();
    const timer = setInterval(() => p.again(now), told ? matching.suggestionsWithin : 1500);
    const off = matching.onSuggestions(p.library, () => p.again(now));
    return () => {
      clearInterval(timer);
      off();
    };
  });

  const yes = () => {
    const [now, best] = [untracked(item), untracked(hit)];
    if (now?.enabled && best) p.choose(now, best);
  };
  const skip = () => {
    const now = untracked(id);
    if (now) skipped.update((all) => new Set([...all, now]));
  };
  const turn = (by: number) => () => {
    const n = untracked(item)?.candidates.length ?? 0;
    if (n > 1) picked.set((untracked(picked) + by + n) % n);
  };
  const act = (run: (now: ReviewRow) => void) => () => {
    const now = untracked(item);
    if (now) run(now);
  };
  /** The search has a window of its own, and the next item waits behind it. */
  const search = (now: ReviewRow) => {
    p.search(now);
    skip();
  };
  const keys = {
    y: yes,
    n: act((now) => p.leave(now)),
    s: act(search),
    u: () => p.undo(),
    l: act((now) => now.file_id && sound.toggle(now.file_id)),
    right: skip,
    down: turn(1),
    up: turn(-1),
  };
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  return (
    <Modal
      label={t("Matches in {name}", { name: p.name })}
      title={p.left ? t("{left} to go", { left: count(p.left) }) : t("All done")}
      eyebrow={p.name +
        (skipped().size ? ("  ·  " + plural(skipped().size, "{n} skipped", "{n} skipped")) : "")}
      closeId="run-close"
      close={p.close}
      width={1080}
      height="90%"
      actions={p.undoes
        ? (
          <Button
            small
            id="run-undo"
            icon="restart"
            label={t("Undo {undoes}", { undoes: p.undoes })}
            press={() => p.undo()}
          />
        )
        : undefined}
    >
      <View
        style={{ flex: 1, minHeight: 0 }}
        onFocusIn={() => {
          release();
          unbind = keymap.bind(keys, { forFocus: true });
        }}
        onFocusOut={release}
      >
        <Scroll style={{ flex: 1 }} contentStyle={{ padding: 22, gap: 18 }}>
          {id()
            ? (
              <View
                style={{
                  flexDirection: narrow() ? "column" : "row",
                  alignItems: "stretch",
                  gap: 16,
                }}
              >
                <Half
                  title={t("Your files")}
                  wide={wide()}
                  picture={known()?.picture}
                  name={item()!.title}
                  about={facts([
                    item()!.context,
                    item()!.year,
                    named(item()!.kind),
                    plural(item()!.files, "{n} file", "{n} files"),
                  ])}
                >
                  {item()!.file_id
                    ? (
                      <View style={[row, { gap: 12 }]}>
                        <Button
                          small
                          id="run-listen"
                          icon={sound.file() ? "pause" : "play"}
                          label={sound.loading()
                            ? t("Getting it ready…")
                            : sound.file()
                            ? t("Stop")
                            : t("Listen")}
                          press={act((now) => sound.toggle(untracked(sound.file) || now.file_id!))}
                        />
                        <Text style={[type.meta, { flex: 1, fontSize: 12.5 }]}>
                          {sound.problem() || t("Plays 30 seconds of it.")}
                        </Text>
                      </View>
                    )
                    : null}
                  <Files item={item()!} known={known()} sound={sound} />
                </Half>
                <Half
                  id="run-suggestion"
                  title={item()!.candidates.length > 1
                    ? t("Suggestion {picked} of {candidates}", {
                      picked: picked() + 1,
                      candidates: item()!.candidates.length,
                    })
                    : t("Suggestion")}
                  wide={wide()}
                  picture={hit()?.poster ?? undefined}
                  name={hit()?.title ??
                    (pending() ? t("Reading the suggestions…") : t("Nothing found"))}
                  about={hit()
                    ? facts([
                      hit()!.artist,
                      hit()!.album,
                      hit()!.year,
                      hit()!.runtime_minutes && t("{n} min", { n: hit()!.runtime_minutes! }),
                      hit()!.note,
                    ])
                    : pending()
                    ? ""
                    : t("Search for it, or leave it as it is.")}
                >
                  {hit() ? <Reasons hit={hit()!} /> : null}
                  {hit()?.edition ? <EditionSongs edition={hit()!.edition!} /> : null}
                  {item()!.candidates.length > 1
                    ? (
                      <View style={{ gap: 6 }}>
                        <Each of={item()!.candidates.slice(0, 8)} key={(c) => c.choice}>
                          {(c, i) => (
                            <Tap
                              id={"run-candidate-" + i()}
                              label={c().title + (c().year ? ", " + c().year : "")}
                              selected={picked() === i()}
                              press={() => picked.set(i())}
                              style={{
                                paddingHorizontal: 12,
                                paddingVertical: 8,
                                gap: 2,
                                ...rounding.button,
                                backgroundColor: picked() === i() ? ink.selected : ink.raised,
                              }}
                            >
                              <Text style={[type.label, { numberOfLines: 1 }]}>{c().title}</Text>
                              <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                                {facts([c().artist, c().year, c().note])}
                              </Text>
                            </Tap>
                          )}
                        </Each>
                      </View>
                    )
                    : null}
                </Half>
              </View>
            )
            : (
              <View style={{ gap: 14, alignItems: "flex-start" }}>
                <Text style={type.body}>
                  {p.items.length < p.left
                    ? t("Loading more…")
                    : skipped().size
                    ? t("You have seen them all. The skipped ones still wait.")
                    : t("Nothing waits here.")}
                </Text>
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  {skipped().size
                    ? (
                      <Button
                        id="run-skipped"
                        label={plural(
                          skipped().size,
                          "Look at the {n} skipped",
                          "Look at the {n} skipped",
                        )}
                        press={() => skipped.set(new Set())}
                      />
                    )
                    : null}
                  {p.then
                    ? <Button primary id="run-then" label={p.then.label} press={p.then.go} />
                    : null}
                </View>
              </View>
            )}
        </Scroll>
        <View style={{ gap: 12, padding: 20, borderTopWidth: 1, borderColor: ink.rule }}>
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Button
              primary
              id="run-yes"
              icon="check"
              label={t("Yes, this is it")}
              disabled={!hit() || !item()?.enabled}
              press={yes}
            />
            <Button id="run-skip" label={t("Skip")} disabled={!id()} press={skip} />
            <Button
              id="run-search"
              icon="search"
              label={t("Search")}
              disabled={!id()}
              press={act(search)}
            />
            <Button
              quiet
              id="run-leave"
              label={t("Leave it without a match")}
              disabled={!id()}
              press={act((now) => p.leave(now))}
            />
          </View>
          <Text style={[type.meta, { fontSize: 12, minHeight: 16, numberOfLines: 1 }]}>
            {p.said ||
              (narrow() ? "" : t(
                "Y takes it, → skips, L listens, S searches, N leaves it, ↑ ↓ change the suggestion, U undoes.",
              ))}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

/** One side: a large picture, the name and what is known. */
function Half(p: {
  id?: string;
  title: string;
  wide: boolean;
  picture?: Art;
  name: string;
  about: string;
  children?: JSX.Element;
}) {
  return (
    <View
      testID={p.id}
      style={{
        flex: narrow() ? undefined : 1,
        minWidth: 0,
        gap: 14,
        padding: 18,
        ...rounding.card,
        backgroundColor: ink.raised,
      }}
    >
      <Text style={type.mono}>{capitals(p.title)}</Text>
      <View style={[row, { gap: 16, alignItems: "flex-start" }]}>
        <View style={{ width: narrow() ? 96 : 168, aspectRatio: p.wide ? 1 : 2 / 3 }}>
          <ArtView src={p.picture} radius={8} fallbackIcon={p.wide ? "music" : "movie"} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          <Text style={[type.title, { fontSize: 20, lineHeight: 26, numberOfLines: 3 }]}>
            {p.name}
          </Text>
          <Text style={type.body}>{p.about}</Text>
        </View>
      </View>
      {p.children}
    </View>
  );
}

/** What agrees, and in another color what does not. */
function Reasons(p: { hit: matching.Candidate }) {
  return (
    <View style={{ gap: 4 }}>
      <Each of={factsOf(p.hit)} key={(fact) => fact.text}>
        {(fact) => (
          <Text
            style={[type.meta, {
              fontSize: 13,
              lineHeight: 19,
              color: fact().against ? ink.fair : ink.secondary,
            }]}
          >
            {fact().text}
          </Text>
        )}
      </Each>
    </View>
  );
}

/** The songs of the suggested album. The ones that are here too stand out. */
function EditionSongs(p: { edition: matching.Edition }) {
  const all = signal(false);
  const songs = () => p.edition.songs;
  const listed = () => all() ? songs() : songs().slice(0, shown);
  const here = () => songs().filter((s) => s.here).length;
  const discs = () => songs().some((s) => s.disc > 1);
  return (
    <View testID="run-songs" style={{ gap: 4 }}>
      <Text style={type.label}>
        {here() === songs().length
          ? plural(songs().length, "All {n} song are here", "All {n} songs are here")
          : plural(
            songs().length,
            "{here} of its {n} song are here",
            "{here} of its {n} songs are here",
            { here: count(here()) },
          )}
      </Text>
      <Text style={[type.meta, { fontSize: 12 }]}>
        {facts([p.edition.date, p.edition.country, p.edition.media])}
      </Text>
      <Each of={listed()} key={(s) => s.disc + "-" + s.position}>
        {(s) => (
          <View style={[row, { gap: 10, minHeight: 22 }]}>
            <View style={{ width: 14 }}>
              {s().here ? <Icon name="check" size={12} color={ink.good} /> : null}
            </View>
            <Text
              style={[type.meta, {
                flex: 1,
                fontSize: 12.5,
                numberOfLines: 1,
                color: s().here ? ink.text : ink.muted,
              }]}
            >
              {(discs() ? s().disc + "-" : "") + s().position + "  " + s().title}
            </Text>
            <Text style={[type.meta, { fontSize: 12.5 }]}>
              {s().duration_ms ? songTime(s().duration_ms!) : ""}
            </Text>
          </View>
        )}
      </Each>
      {songs().length > listed().length
        ? (
          <Button
            small
            quiet
            label={t("Show all {songs}", { songs: count(songs().length) })}
            press={() => all.set(true)}
          />
        )
        : null}
    </View>
  );
}

const shown = 12;
/** The folder and the file names, and the tags where they say more. */
function Files(p: { item: ReviewRow; known?: Known; sound: Samples }) {
  const files = () => p.known?.files ?? [];
  const tags = () => {
    const file = files()[0];
    return file ? facts([file.album_artist, file.album]) : "";
  };
  const name = (path: string) => path.split("/").at(-1) ?? path;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ gap: 3 }}>
        <Text style={type.label}>{t("Folder")}</Text>
        <Text style={type.meta}>
          {p.item.folder || files()[0]?.folder || p.item.path || p.item.evidence}
        </Text>
      </View>
      {tags()
        ? (
          <View style={{ gap: 3 }}>
            <Text style={type.label}>{t("Artist and album of the files")}</Text>
            <Text style={type.meta}>{tags()}</Text>
          </View>
        )
        : null}
      <View style={{ gap: 4 }}>
        <Text style={type.label}>
          {plural(p.known?.total ?? p.item.files, "{n} file", "{n} files")}
        </Text>
        {p.known ? null : <Text style={type.meta}>{t("Reading the file names…")}</Text>}
        <Each of={files().slice(0, shown)} key={(f) => f.file_id}>
          {(f) => (
            <View style={[row, { gap: 10 }]}>
              {p.item.file_id
                ? (
                  <Tap
                    label={p.sound.file() === f().file_id
                      ? t("Stop {path}", { path: name(f().path) })
                      : t("Listen to {path}", { path: name(f().path) })}
                    press={() => p.sound.toggle(untracked(f).file_id)}
                    style={[center, { width: 24, height: 24, ...rounding.button }]}
                  >
                    <Icon
                      name={p.sound.file() === f().file_id ? "pause" : "play"}
                      size={11}
                      color={ink.accent}
                    />
                  </Tap>
                )
                : null}
              <Text style={[type.meta, { flex: 1, fontSize: 12.5, numberOfLines: 1 }]}>
                {name(f().path)}
              </Text>
              <Text style={[type.meta, { fontSize: 12.5 }]}>
                {f().duration_ms ? songTime(f().duration_ms!) : ""}
              </Text>
            </View>
          )}
        </Each>
        {(p.known?.total ?? 0) > shown
          ? (
            <Text style={type.meta}>
              {plural(
                p.known!.total - Math.min(shown, files().length),
                "and {n} more",
                "and {n} more",
              )}
            </Text>
          )
          : null}
      </View>
    </View>
  );
}
