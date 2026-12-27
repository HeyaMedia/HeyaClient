// The smart playlist page: rules on top, the songs they pick now below.
import { hoursOf } from "../../library";
import { saveSongs } from "../../components/Cards";
import { softEnds } from "../../components/Layout";
import { playFrom } from "../../components/PlayFrom";
import { cleanup, computed, effect, List, type Signal, signal, Text, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import { useBrowseList } from "../../api/browseList";
import { hydrate, songPage } from "../../api/catalog";
import { describe } from "../../api/client";
import { loadPreview, smartQuery, type SmartRules, soundList } from "../../api/smart";
import { freshMix } from "../../components/MixRules";
import { ListEnd, PageStatus } from "../../components/BrowseControls";
import { Button } from "../../components/Controls";
import {
  blank,
  changePage,
  pageOf,
  RuleBuilder,
  type RuleField,
  type RuleKit,
  type RulePage,
  rulesOf,
} from "../../components/RuleEditor";
import { collectTracks } from "../../components/MusicTracks";
import { notify } from "../../components/Toast";
import { TrackHeader, TrackRow } from "../../components/Tracks";
import { PlaylistName } from "../../components/SongTools";
import { openPlaylist, openSection, type QueueSource, start } from "../../store";
import { createPlaylist, type Playlist, setPlaylistRules } from "../../api/playlists";
import { compact, inset, row, type } from "../../theme";
import { shuffle } from "./play";

/** The moods that music analysis finds. */
const moods = [
  "relaxed",
  "happy",
  "sad",
  "aggressive",
  "party",
  "acoustic",
  "electronic",
  "instrumental",
].map((id) => ({ id, label: soundList("mood", id).name }));
const fields = (): RuleField[] => [
  { id: "similar", label: t("Sound"), kind: "seed", is: t("is like"), not: t("is not like") },
  {
    id: "describe",
    label: t("Description"),
    kind: "text",
    is: t("matches"),
    not: t("does not match"),
    hint: t("rainy night drive, under 100 BPM"),
  },
  { id: "mood", label: t("Mood"), kind: "choice", is: t("is"), not: t("is not"), choices: moods },
  { id: "tempo", label: t("BPM"), kind: "range", is: t("between"), not: t("not between") },
  { id: "genre", label: t("Genre"), kind: "text", is: t("is"), not: t("is not"), hint: t("Jazz") },
  {
    id: "text",
    label: t("Title, album or artist"),
    kind: "text",
    is: t("contains"),
    not: t("does not contain"),
    hint: t("Live"),
  },
  { id: "loved", label: t("Loved"), kind: "flag", is: t("yes"), not: t("no") },
  { id: "favorite", label: t("Favorite"), kind: "flag", is: t("yes"), not: t("no") },
  {
    id: "played",
    label: t("Last played"),
    kind: "days",
    is: t("in the last"),
    not: t("not in the last"),
  },
  { id: "plays", label: t("Plays"), kind: "range", is: t("between"), not: t("not between") },
  { id: "added", label: t("Added"), kind: "days", is: t("in the last"), not: t("not in the last") },
  { id: "year", label: t("Year"), kind: "range", is: t("between"), not: t("not between") },
  { id: "length", label: t("Minutes"), kind: "range", is: t("between"), not: t("not between") },
];
const sorts = (): RuleKit["sorts"] => [
  { id: "closest", label: t("Closest sound") },
  { id: "random", label: t("New order daily") },
  { id: "added", label: t("Newest in the library") },
  { id: "played", label: t("Last played") },
  { id: "plays", label: t("Most played") },
  { id: "year", label: t("Newest release") },
  { id: "title", label: t("Title") },
];
const starters = (): RuleKit["starters"] => [
  {
    id: "monday",
    label: t("New every Monday"),
    make: () => ({ rules: [], mix: freshMix(), limit: 50 }),
  },
  {
    id: "forgotten",
    label: t("Forgotten favorites"),
    make: () => ({
      rules: [blank("favorite"), blank("played", { not: true, days: "90" })],
      sort: "random",
    }),
  },
  {
    id: "calm",
    label: t("Calm evening"),
    make: () => ({
      rules: [
        blank("describe", { text: "calm acoustic evening" }),
        blank("length", { to: "8" }),
      ],
      sort: "closest",
    }),
  },
  {
    id: "workout",
    label: t("Workout"),
    make: () => ({
      rules: [blank("describe", { text: "energetic workout music between 120 and 150 bpm" })],
      sort: "closest",
    }),
  },
  {
    id: "unheard",
    label: t("Never played"),
    make: () => ({ rules: [blank("plays", { from: "0", to: "0" })], sort: "random" }),
  },
];

const kit = (): RuleKit => ({
  noun: "songs",
  fields: fields(),
  sorts: sorts(),
  // A new playlist starts with 100.
  limits: [25, 50, 100, 200, 500],
  starters: starters(),
});

// A new smart playlist keeps its rules while the app runs, until it is saved.
const empty = (): RulePage => ({ match: "all", rules: [], sort: "random", limit: 100 });
const unsaved = signal<RulePage>(empty());
/** Opens a new smart playlist that starts with these rules. */
export function startSmart(rules: SmartRules) {
  unsaved.set({ ...pageOf(kit(), rules), limit: 100 });
  openSection("Music", "Smart playlist");
}

/** The page that edits a smart playlist's rules. */
export const smartArea = (id: string) => "smart/" + id;

/** The saved rules name a sound by its ID. Reads the titles to show. */
async function nameSeeds(draft: Signal<RulePage>) {
  const ids = untracked(draft).rules.flatMap((rule) => rule.seed?.id ?? []);
  if (!ids.length) return;
  const page = await hydrate(ids).then((model) => model.page, () => undefined);
  const titles = new Map((page?.items ?? []).map((item) => [item.id, item.title]));
  changePage(draft, {
    rules: untracked(draft).rules.map((rule) =>
      rule.seed?.title === "…"
        ? {
          ...rule,
          seed: {
            id: rule.seed.id,
            title: titles.get(rule.seed.id) ?? t("No longer in the library"),
          },
        }
        : rule
    ),
  });
}

/** Makes a smart playlist, or edits the rules of `list`. */
export function SmartPlaylists(p: { list?: Playlist }) {
  const list = p.list;
  const draft = list?.rules ? signal(pageOf(kit(), list.rules)) : unsaved;
  if (list) void nameSeeds(draft);
  // Typing settles before the server picks again.
  const settled = signal(untracked(() => JSON.stringify(rulesOf(kit(), draft()) ?? null)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const next = JSON.stringify(rulesOf(kit(), draft()) ?? null);
    clearTimeout(timer);
    timer = setTimeout(() => settled.set(next), 300);
  });
  cleanup(() => clearTimeout(timer));
  const query = computed(() => {
    const rules = JSON.parse(settled()) as SmartRules | null;
    return rules ? smartQuery(rules) : undefined;
  });
  const state = useBrowseList({ query, pick: songPage, key: (song) => song.id });
  const rows = computed(() => (query() ? state.rows().slice() : []));
  const naming = signal<"" | "rules" | "songs">("");
  const saving = signal(false);
  const source = (): QueueSource => ({ name: t("Smart playlist"), open: () => {} });
  const all = () => collectTracks(untracked(query)!);
  const play = (id?: string) =>
    void playFrom(
      all,
      (songs) =>
        start(songs, Math.max(0, songs.findIndex((song) => song.id === id)), true, {
          source: source(),
        }),
    );
  const facts = () => {
    const first = query() ? state.first() : undefined;
    if (!first?.total) return "";
    const length = first.page?.duration_ms;
    return [plural(first.total, "{n} song", "{n} songs"), length ? hoursOf(length) : ""]
      .filter(Boolean).join("  ·  ");
  };
  /** The rules on the page, once each has its value. */
  const complete = () => {
    const rules = rulesOf(kit(), draft());
    return rules?.rules?.length === draft().rules.length ? rules : undefined;
  };
  const saveRules = async (name: string) => {
    const rules = untracked(complete);
    if (!rules) return { text: t("Finish each rule first.") };
    const made = await createPlaylist(name, [], rules);
    if (made.failure) return made.failure;
    loadPreview(made.id!);
    unsaved.set(empty());
    openPlaylist(made.id!);
    notify(t("Saved {name}. It updates by itself.", { name: made.name! }), { tone: "good" });
    return null;
  };
  const update = async () => {
    const rules = untracked(complete);
    if (!list || !rules || untracked(saving)) return;
    saving.set(true);
    const failed = await setPlaylistRules(list.id, rules);
    saving.set(false);
    if (failed) {
      return notify(t("Could not save the rules. {text}", { text: failed.text }), { tone: "poor" });
    }
    loadPreview(list.id);
    openPlaylist(list.id);
    notify(t("Saved the rules of {name}", { name: list.name }), { tone: "good" });
  };
  const save = async (name: string) => {
    let songs;
    try {
      songs = await all();
    } catch (e) {
      return { text: describe(e) };
    }
    return await saveSongs(name, songs);
  };
  return (
    <>
      <List
        testID="smart-songs"
        each={rows()}
        keyExtractor={(song) => song.id}
        estimatedItemSize={62}
        style={{ flex: 1, maskImage: softEnds() }}
        onLoadMore={state.loadMore}
        contentStyle={{ paddingBottom: 30 }}
        header={
          <View style={{ paddingHorizontal: inset(), paddingTop: compact() ? 20 : 26, gap: 18 }}>
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.page}>{list?.name ?? t("Smart playlist")}</Text>
              <Text style={type.body}>
                {t(
                  "Choose rules, and the server picks the songs. A saved smart playlist updates by itself as you listen and add music.",
                )}
              </Text>
            </View>
            <RuleBuilder kit={kit()} draft={draft} />
            {draft().rules.length || draft().mix
              ? (
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  {list
                    ? (
                      <Button
                        primary
                        small
                        id="smart-update"
                        icon="check"
                        label={t("Save rules")}
                        disabled={!complete() || saving()}
                        press={() => void update()}
                      />
                    )
                    : (
                      <Button
                        primary
                        small
                        id="smart-save"
                        icon="plus"
                        label={t("Save smart playlist")}
                        disabled={!complete()}
                        press={() => naming.set("rules")}
                      />
                    )}
                </View>
              )
              : null}
            {rows().length
              ? (
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  <Button
                    small
                    icon="play"
                    label={t("Play")}
                    press={() => play()}
                  />
                  <Button
                    small
                    icon="shuffle"
                    label={t("Shuffle")}
                    press={() =>
                      void playFrom(all, (songs) => shuffle(songs, source()))}
                  />
                  <Button
                    small
                    quiet
                    id="smart-copy"
                    icon="queue"
                    label={t("Copy to a playlist")}
                    press={() => naming.set("songs")}
                  />
                  <Text testID="smart-facts" style={type.meta}>{facts()}</Text>
                </View>
              )
              : null}
            {rows().length ? <TrackHeader showArt columns /> : null}
          </View>
        }
        footer={
          <View style={{ paddingHorizontal: inset(), paddingTop: 16 }}>
            {!query()
              ? draft().mix ? null : (
                <Text style={type.body}>
                  {t("Add a rule, or start from one of the examples.")}
                </Text>
              )
              : !state.first()
              ? <PageStatus state={state} />
              : !rows().length
              ? <Text style={type.body}>{t("No songs match these rules.")}</Text>
              : <ListEnd state={state} />}
          </View>
        }
      >
        {(song, index) => (
          <View style={{ paddingHorizontal: inset() }}>
            <TrackRow
              number={index() + 1}
              item={song()}
              showArt
              columns
              press={() => play(song().id)}
            />
          </View>
        )}
      </List>
      {naming()
        ? (
          <PlaylistName
            title={naming() === "rules"
              ? t("Save smart playlist")
              : t("Copy these songs to a playlist")}
            action={t("Save playlist")}
            initial=""
            close={() => naming.set("")}
            save={untracked(naming) === "rules" ? saveRules : save}
          />
        )
        : null}
    </>
  );
}
