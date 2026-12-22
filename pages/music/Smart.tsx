// The smart playlist page: rules on top, the songs they pick now below.
import { busy, playFrom } from "../../components/PlayFrom";
import { cleanup, computed, effect, List, type Signal, signal, Text, untracked, View } from "nsh";
import { Input, MenuButton } from "nsh/base";
import { useBrowseList } from "../../api/browseList";
import { hydrate, songPage } from "../../api/catalog";
import { describe } from "../../api/client";
import {
  loadPreview,
  type SmartField,
  smartQuery,
  type SmartRule,
  type SmartRules,
  soundList,
} from "../../api/smart";
import { ListEnd, PageStatus } from "../../components/BrowseControls";
import { Button, Circle, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { collectTracks } from "../../components/MusicTracks";
import { notify } from "../../components/Toast";
import { TrackHeader, TrackRow } from "../../components/Tracks";
import { PlaylistName } from "../../player/Player";
import {
  createPlaylist,
  newPlaylistName,
  openPlaylist,
  openSection,
  playing,
  type Playlist,
  type QueueSource,
  setPlaylistRules,
  start,
  trackId,
} from "../../store";
import { center, compact, ink, inset, radius, ring, row, type } from "../../theme";
import { shuffle } from "../Music";
import { spoken } from "./PlaylistHero";
import { findSeeds } from "./Stations";

type Kind = "days" | "range" | "text" | "seed" | "flag" | "mood";
const fields: {
  id: SmartField;
  label: string;
  kind: Kind;
  is: string;
  not: string;
  hint?: string;
}[] = [
  { id: "similar", label: "Sound", kind: "seed", is: "is like", not: "is not like" },
  {
    id: "describe",
    label: "Description",
    kind: "text",
    is: "matches",
    not: "does not match",
    hint: "rainy night drive, under 100 BPM",
  },
  { id: "mood", label: "Mood", kind: "mood", is: "is", not: "is not" },
  { id: "tempo", label: "BPM", kind: "range", is: "between", not: "not between" },
  { id: "genre", label: "Genre", kind: "text", is: "is", not: "is not", hint: "Jazz" },
  {
    id: "text",
    label: "Title, album or artist",
    kind: "text",
    is: "contains",
    not: "does not contain",
    hint: "Live",
  },
  { id: "loved", label: "Loved", kind: "flag", is: "yes", not: "no" },
  { id: "favorite", label: "Favorite", kind: "flag", is: "yes", not: "no" },
  { id: "played", label: "Last played", kind: "days", is: "in the last", not: "not in the last" },
  { id: "plays", label: "Plays", kind: "range", is: "between", not: "not between" },
  { id: "added", label: "Added", kind: "days", is: "in the last", not: "not in the last" },
  { id: "year", label: "Year", kind: "range", is: "between", not: "not between" },
  { id: "length", label: "Minutes", kind: "range", is: "between", not: "not between" },
];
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
const fieldOf = (id: SmartField) => fields.find((field) => field.id === id) ?? fields[0];

const sorts = [
  { id: "closest", label: "Closest sound" },
  { id: "random", label: "New order daily" },
  { id: "added", label: "Newest in the library" },
  { id: "played", label: "Last played" },
  { id: "plays", label: "Most played" },
  { id: "year", label: "Newest release" },
  { id: "title", label: "Title" },
] as const;
const limits = [25, 50, 100, 200, 500];

/** A rule as the page edits it. Numbers stay text until the rule is sent. */
interface Draft {
  key: number;
  field: SmartField;
  not: boolean;
  days: string;
  from: string;
  to: string;
  text: string;
  seed?: { id: string; title: string };
}
let keys = 0;
const blank = (field: SmartField, more: Partial<Draft> = {}): Draft => ({
  key: ++keys,
  field,
  not: false,
  days: "30",
  from: "",
  to: "",
  text: "",
  ...more,
});

const starters: { id: string; label: string; make: () => Partial<Page> }[] = [
  {
    id: "forgotten",
    label: "Forgotten favorites",
    make: () => ({
      rules: [blank("favorite"), blank("played", { not: true, days: "90" })],
      sort: "random",
    }),
  },
  {
    id: "calm",
    label: "Calm evening",
    make: () => ({
      rules: [blank("describe", { text: "calm acoustic evening" }), blank("length", { to: "8" })],
      sort: "closest",
    }),
  },
  {
    id: "workout",
    label: "Workout",
    make: () => ({
      rules: [blank("describe", { text: "energetic workout music between 120 and 150 bpm" })],
      sort: "closest",
    }),
  },
  {
    id: "unheard",
    label: "Never played",
    make: () => ({ rules: [blank("plays", { from: "0", to: "0" })], sort: "random" }),
  },
];

interface Page {
  match: "all" | "any";
  rules: Draft[];
  sort: (typeof sorts)[number]["id"];
  limit: number;
}
// A new smart playlist keeps its rules while the app runs, until it is saved.
const empty = (): Page => ({ match: "all", rules: [], sort: "random", limit: 100 });
const unsaved = signal<Page>(empty());
const change = (draft: Signal<Page>, more: Partial<Page>) =>
  draft.update((page) => ({ ...page, ...more }));

/** Opens a new smart playlist that starts with these rules. */
export function startSmart(rules: SmartRules) {
  unsaved.set({ ...pageOf(rules), limit: 100 });
  openSection("Music", "Smart playlist");
}

/** The page that edits a smart playlist's rules. */
export const smartArea = (id: string) => "smart/" + id;

/** A saved playlist's rules as the page edits them. */
function pageOf(saved: SmartRules): Page {
  const text = (n?: number | null) => (n == null ? "" : String(n));
  const rules = (saved.rules ?? []).map((rule) =>
    blank(rule.field, {
      not: !!rule.not,
      ...(rule.days == null ? {} : { days: text(rule.days) }),
      from: text(rule.from),
      to: text(rule.to),
      text: rule.text ?? "",
      seed: rule.id ? { id: rule.id, title: "…" } : undefined,
    })
  );
  return {
    match: saved.match ?? "all",
    rules,
    sort: saved.sort ?? "random",
    limit: saved.limit ?? 100,
  };
}
/** The saved rules name a sound by its ID. Reads the titles to show. */
async function nameSeeds(draft: Signal<Page>) {
  const ids = untracked(draft).rules.flatMap((rule) => rule.seed?.id ?? []);
  if (!ids.length) return;
  const page = await hydrate(ids).then((model) => model.page, () => undefined);
  const titles = new Map((page?.items ?? []).map((item) => [item.id, item.title]));
  change(draft, {
    rules: untracked(draft).rules.map((rule) =>
      rule.seed?.title === "…"
        ? {
          ...rule,
          seed: { id: rule.seed.id, title: titles.get(rule.seed.id) ?? "No longer in the library" },
        }
        : rule
    ),
  });
}

/** The rule for the server, or undefined while it misses a value. */
function ruleOf(d: Draft): SmartRule | undefined {
  const base = { field: d.field, ...(d.not ? { not: true } : {}) };
  const number = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : undefined);
  switch (fieldOf(d.field).kind) {
    case "flag":
      return base;
    case "days": {
      const days = number(d.days);
      return days && days <= 3650 ? { ...base, days } : undefined;
    }
    case "range": {
      const from = number(d.from);
      const to = number(d.to);
      if ((from === undefined && to === undefined) || (from ?? 0) > (to ?? Infinity)) {
        return undefined;
      }
      return {
        ...base,
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      };
    }
    case "mood":
    case "text":
      return d.text.trim() ? { ...base, text: d.text.trim() } : undefined;
    case "seed":
      return d.seed ? { ...base, id: d.seed.id } : undefined;
  }
}
export function rulesOf(page: Page): SmartRules | undefined {
  const rules = page.rules.flatMap((d) => ruleOf(d) ?? []);
  if (!rules.length) return undefined;
  const sound = rules.some((rule) =>
    !rule.not && (rule.field === "similar" || rule.field === "describe")
  );
  return {
    match: page.match,
    rules,
    sort: page.sort === "closest" && !sound ? "random" : page.sort,
    limit: page.limit,
  };
}

const box = () => ({
  minHeight: 40,
  paddingHorizontal: 12,
  color: ink.text,
  caretColor: ink.accent,
  placeholderColor: ink.muted,
  backgroundColor: ink.glass,
  borderRadius: radius.button,
});

function Pick(p: {
  id: string;
  label: string;
  value: string;
  items: { id: string; label: string; checked?: boolean }[];
  choose: (id: string) => void;
}) {
  return (
    <MenuButton
      testID={p.id}
      accessibilityLabel={p.label + ": " + p.value}
      items={p.items}
      onSelect={(e) => p.choose(e.id)}
      style={[row, {
        minHeight: 40,
        gap: 8,
        paddingHorizontal: 12,
        borderRadius: radius.button,
        backgroundColor: ink.glass,
      }]}
    >
      <Text style={[type.label, { fontSize: 13 }]}>{p.value}</Text>
      <View style={{ transform: [{ rotate: "90deg" }] }}>
        <Icon name="right" size={13} color={ink.muted} />
      </View>
    </MenuButton>
  );
}

/** Finds the song, artist or album that a sound rule compares with. */
function SeedPicker(p: { rule: Draft; choose: (seed: Draft["seed"]) => void }) {
  const query = signal("");
  const found = signal<{ id: string; title: string; note: string }[]>([]);
  const problem = signal("");
  effect(() => {
    const words = query().trim();
    if (!words) return;
    let active = true;
    const timer = setTimeout(() => {
      void Promise.all([
        findSeeds("track", words),
        findSeeds("artist", words),
        findSeeds("album", words),
      ])
        .then(([tracks, artists, albums]) => {
          if (!active) return;
          problem.set("");
          found.set([
            ...tracks.slice(0, 4).map((c) => ({
              id: c.id,
              title: c.title,
              note: "Song · " + (c.note ?? ""),
            })),
            ...artists.slice(0, 2).map((c) => ({ id: c.id, title: c.title, note: "Artist" })),
            ...albums.slice(0, 2).map((c) => ({
              id: c.id,
              title: c.title,
              note: "Album · " + (c.note ?? ""),
            })),
          ]);
        })
        .catch((e) => {
          if (active) problem.set(describe(e));
        });
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const now = () => {
    const item = playing();
    return item?.serverAudio?.kind === "track" ? item : undefined;
  };
  return (
    <View style={{ flex: 1, minWidth: 200, gap: 6 }}>
      {p.rule.seed
        ? (
          <View style={[row, { gap: 4 }]}>
            <Text style={[type.label, { flexShrink: 1, numberOfLines: 1, color: ink.accent }]}>
              {p.rule.seed.title}
            </Text>
            <Circle
              id={"rule-seed-clear-" + p.rule.key}
              label="Choose another"
              icon="close"
              size={14}
              press={() => p.choose(undefined)}
            />
          </View>
        )
        : (
          <>
            <View style={[row, { gap: 8 }]}>
              <Input
                testID={"rule-seed-" + p.rule.key}
                accessibilityLabel="Song, artist or album"
                value={query()}
                onChange={(e) => {
                  query.set(e.value.slice(0, 200));
                  if (!e.value.trim()) found.set([]);
                }}
                placeholder="Song, artist or album"
                focusVisibleStyle={ring()}
                style={[box(), { flex: 1, minWidth: 0 }]}
              />
              {now()
                ? (
                  <Button
                    small
                    quiet
                    label="Now playing"
                    press={() => p.choose({ id: trackId(now()!), title: now()!.title })}
                  />
                )
                : null}
            </View>
            {problem() ? <Text style={type.meta}>{problem()}</Text> : null}
            <Each of={query().trim() ? found() : []} key={(seed) => seed.id}>
              {(seed) => (
                <Tap
                  id={"rule-seed-choice-" + seed().id}
                  label={seed().title + ", " + seed().note}
                  press={() => p.choose({ id: seed().id, title: seed().title })}
                  hover={{ backgroundColor: ink.raised }}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    gap: 2,
                    borderRadius: radius.button,
                  }}
                >
                  <Text style={[type.label, { numberOfLines: 1 }]}>{seed().title}</Text>
                  <Text style={[type.meta, { numberOfLines: 1 }]}>{seed().note}</Text>
                </Tap>
              )}
            </Each>
          </>
        )}
    </View>
  );
}

function RuleRow(p: { draft: Signal<Page>; rule: Draft }) {
  const draft = p.draft;
  const field = () => fieldOf(p.rule.field);
  const edit = (more: Partial<Draft>) =>
    change(draft, {
      rules: untracked(draft).rules.map((
        rule,
      ) => (rule.key === p.rule.key ? { ...rule, ...more } : rule)),
    });
  const number = (key: "days" | "from" | "to", label: string) => (
    <Input
      testID={"rule-" + key + "-" + p.rule.key}
      accessibilityLabel={field().label + ", " + label}
      value={p.rule[key]}
      onChange={(e) => edit({ [key]: e.value.replace(/\D/g, "").slice(0, 5) })}
      placeholder={label}
      focusVisibleStyle={ring()}
      style={[box(), { width: 78 }]}
    />
  );
  // The kind decides which inputs show; a computed string keeps them while their text changes.
  const kind = computed(() => field().kind);
  return (
    <View
      testID={"smart-rule-" + p.rule.key}
      style={[row, {
        flexWrap: "wrap",
        gap: 8,
        padding: 8,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
        alignItems: "flex-start",
      }]}
    >
      <Pick
        id={"rule-field-" + p.rule.key}
        label="Rule"
        value={field().label}
        items={fields.map(({ id, label }) => ({ id, label, checked: id === p.rule.field }))}
        choose={(id) =>
          edit({
            ...blank(id as SmartField, id === "mood" ? { text: moods[0].id } : {}),
            key: p.rule.key,
          })}
      />
      <Pick
        id={"rule-not-" + p.rule.key}
        label="Condition"
        value={p.rule.not ? field().not : field().is}
        items={[
          { id: "is", label: field().is, checked: !p.rule.not },
          { id: "not", label: field().not, checked: p.rule.not },
        ]}
        choose={(id) => edit({ not: id === "not" })}
      />
      {kind() === "days"
        ? (
          <View style={[row, { gap: 8 }]}>
            {number("days", "30")}
            <Text style={type.body}>days</Text>
          </View>
        )
        : kind() === "range"
        ? (
          <View style={[row, { gap: 8 }]}>
            {number("from", "from")}
            <Text style={type.body}>and</Text>
            {number("to", "to")}
          </View>
        )
        : kind() === "mood"
        ? (
          <Pick
            id={"rule-mood-" + p.rule.key}
            label="Mood"
            value={moods.find((mood) => mood.id === p.rule.text)?.label ?? "Choose a mood"}
            items={moods.map((mood) => ({ ...mood, checked: mood.id === p.rule.text }))}
            choose={(text) => edit({ text })}
          />
        )
        : kind() === "text"
        ? (
          <Input
            testID={"rule-text-" + p.rule.key}
            accessibilityLabel={field().label}
            value={p.rule.text}
            onChange={(e) => edit({ text: e.value.slice(0, 200) })}
            placeholder={field().hint}
            focusVisibleStyle={ring()}
            style={[box(), { flex: 1, minWidth: 180 }]}
          />
        )
        : kind() === "seed"
        ? <SeedPicker rule={p.rule} choose={(seed) => edit({ seed })} />
        : null}
      {kind() === "text" || kind() === "seed" ? null : <View style={{ flex: 1 }} />}
      <Circle
        id={"rule-remove-" + p.rule.key}
        label="Remove rule"
        icon="close"
        size={15}
        press={() =>
          change(draft, {
            rules: untracked(draft).rules.filter((rule) => rule.key !== p.rule.key),
          })}
      />
    </View>
  );
}

function Builder(p: { draft: Signal<Page> }) {
  const draft = p.draft;
  return (
    <View style={{ gap: 12 }}>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Text style={type.meta}>Start from</Text>
        <Each of={starters} key={(starter) => starter.id}>
          {(starter) => (
            <Tap
              id={"smart-start-" + starter().id}
              label={starter().label}
              press={() => change(draft, { match: "all", ...starter().make() })}
              hover={{ backgroundColor: ink.raised }}
              style={[center, {
                minHeight: 32,
                paddingHorizontal: 12,
                borderRadius: radius.round,
                borderWidth: 1,
                borderColor: ink.rule,
              }]}
            >
              <Text style={[type.label, { fontSize: 12.5 }]}>{starter().label}</Text>
            </Tap>
          )}
        </Each>
      </View>
      {draft().rules.length > 1
        ? (
          <View style={[row, { gap: 8 }]}>
            <Text style={type.body}>Songs that match</Text>
            <Pick
              id="smart-match"
              label="Match"
              value={draft().match === "all" ? "all rules" : "any rule"}
              items={[
                { id: "all", label: "all rules", checked: draft().match === "all" },
                { id: "any", label: "any rule", checked: draft().match === "any" },
              ]}
              choose={(id) => change(draft, { match: id === "any" ? "any" : "all" })}
            />
          </View>
        )
        : null}
      <Each of={draft().rules} key={(rule) => rule.key}>
        {(rule) => <RuleRow draft={draft} rule={rule()} />}
      </Each>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Button
          small
          id="smart-add-rule"
          icon="plus"
          label="Add rule"
          disabled={draft().rules.length >= 20}
          press={() => {
            const used = new Set(untracked(draft).rules.map((rule) => rule.field));
            change(draft, {
              rules: [
                ...untracked(draft).rules,
                blank(fields.find((f) => !used.has(f.id))?.id ?? "similar"),
              ],
            });
          }}
        />
        <View style={{ flex: 1 }} />
        <Pick
          id="smart-sort"
          label="Order"
          value={sorts.find((sort) => sort.id === draft().sort)!.label}
          items={sorts.map(({ id, label }) => ({ id, label, checked: id === draft().sort }))}
          choose={(id) => change(draft, { sort: id as Page["sort"] })}
        />
        <Pick
          id="smart-limit"
          label="Length"
          value={"Up to " + draft().limit + " songs"}
          items={limits.map((n) => ({
            id: String(n),
            label: "Up to " + n + " songs",
            checked: n === draft().limit,
          }))}
          choose={(id) => change(draft, { limit: Number(id) })}
        />
      </View>
    </View>
  );
}

/** Makes a smart playlist, or edits the rules of `list`. */
export function SmartPlaylists(p: { list?: Playlist }) {
  const list = p.list;
  const draft = list?.rules ? signal(pageOf(list.rules)) : unsaved;
  if (list) void nameSeeds(draft);
  // Typing settles before the server picks again.
  const settled = signal(untracked(() => JSON.stringify(rulesOf(draft()) ?? null)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const next = JSON.stringify(rulesOf(draft()) ?? null);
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
  const source = (): QueueSource => ({ name: "Smart playlist", open: () => {} });
  const all = () => collectTracks(untracked(query)!);
  const play = (id?: string) =>
    void playFrom(
      "smart",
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
    return [first.total + (first.total === 1 ? " song" : " songs"), length ? spoken(length) : ""]
      .filter(Boolean).join("  ·  ");
  };
  /** The rules on the page, once each has its value. */
  const complete = () => {
    const rules = rulesOf(draft());
    return rules?.rules?.length === draft().rules.length ? rules : undefined;
  };
  const saveRules = async (name: string) => {
    const rules = untracked(complete);
    if (!rules) return { text: "Finish each rule first." };
    const made = await createPlaylist(name, [], rules);
    if (made.failure) return made.failure;
    loadPreview(made.id!);
    unsaved.set(empty());
    openPlaylist(made.id!);
    notify("Saved " + made.name + ". It updates by itself.", { tone: "good" });
    return null;
  };
  const update = async () => {
    const rules = untracked(complete);
    if (!list || !rules || untracked(saving)) return;
    saving.set(true);
    const failed = await setPlaylistRules(list.id, rules);
    saving.set(false);
    if (failed) return notify("Could not save the rules. " + failed.text, { tone: "poor" });
    loadPreview(list.id);
    openPlaylist(list.id);
    notify("Saved the rules of " + list.name, { tone: "good" });
  };
  const save = async (name: string) => {
    let songs;
    try {
      songs = await all();
    } catch (e) {
      return { text: describe(e) };
    }
    const made = await createPlaylist(name, songs.map(trackId));
    if (made.failure) return made.failure;
    notify("Saved " + songs.length + " songs to " + made.name, {
      tone: "good",
      action: { label: "Open", run: () => openPlaylist(made.id!) },
    });
    return null;
  };
  return (
    <>
      <List
        testID="smart-songs"
        each={rows()}
        keyExtractor={(song) => song.id}
        estimatedItemSize={62}
        style={{ flex: 1 }}
        onLoadMore={state.loadMore}
        contentStyle={{ paddingBottom: 30 }}
        header={
          <View style={{ paddingHorizontal: inset(), paddingTop: compact() ? 20 : 26, gap: 18 }}>
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.page}>{list?.name ?? "Smart playlist"}</Text>
              <Text style={type.body}>
                Choose rules, and the server picks the songs. A saved smart playlist updates by
                itself as you listen and add music.
              </Text>
            </View>
            <Builder draft={draft} />
            {draft().rules.length
              ? (
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  {list
                    ? (
                      <Button
                        primary
                        small
                        id="smart-update"
                        icon="check"
                        label="Save rules"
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
                        label="Save smart playlist"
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
                    label="Play"
                    disabled={!!busy()}
                    press={() => play()}
                  />
                  <Button
                    small
                    icon="shuffle"
                    label="Shuffle"
                    disabled={!!busy()}
                    press={() =>
                      void playFrom("smart", all, (songs) => shuffle(songs, source()))}
                  />
                  <Button
                    small
                    quiet
                    id="smart-copy"
                    icon="queue"
                    label="Copy to a playlist"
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
              ? <Text style={type.body}>Add a rule, or start from one of the examples.</Text>
              : !state.first()
              ? <PageStatus state={state} />
              : !rows().length
              ? <Text style={type.body}>No songs match these rules.</Text>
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
            title={naming() === "rules" ? "Save smart playlist" : "Copy these songs to a playlist"}
            action="Save playlist"
            initial={untracked(newPlaylistName)}
            close={() => naming.set("")}
            save={untracked(naming) === "rules" ? saveRules : save}
          />
        )
        : null}
    </>
  );
}
