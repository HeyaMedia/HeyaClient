import { busy, playFrom, working } from "../../components/PlayFrom";
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { later, said, t } from "../../i18n";
import { browse, hydrate, resolveQueueEntries } from "../../api/catalog";
import { describe, sessionVersion } from "../../api/client";
import {
  buildMixQueue,
  type LibraryStation,
  libraryStationQueue,
  type MusicMixSeed,
  musicSeedOptions,
} from "../../api/music";
import { lift, motion } from "../../components/Cards";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Heading, Rail } from "../../components/Layout";
import { openSection, queueSourceForPage, trackId } from "../../store";
import {
  accentPresets,
  center,
  compact,
  gap,
  ink,
  inset,
  mainWidth,
  ring,
  rounding,
  row,
  slab,
  type,
} from "../../theme";

import { PlayMark } from "./PlayMark";
import { searchHits } from "../SearchResults";
import { Retry } from "../../components/Retry";

async function playable(ids: string[]) {
  return ids.length ? (await hydrate(ids)).tracksOn("results") : [];
}

const stations = () => ([
  { id: "library", title: t("Library Radio"), tint: accentPresets.violet.primary },
  { id: "deep_cuts", title: t("Deep Cuts Radio"), tint: accentPresets.teal.primary },
  { id: "time_travel", title: t("Time Travel Radio"), tint: accentPresets.amber.primary },
  { id: "random_album", title: t("Random Album Radio"), tint: accentPresets.rose.primary },
] satisfies { id: LibraryStation; title: string; tint: string }[]);

function StationCard(p: { station: ReturnType<typeof stations>[number] }) {
  const key = () => "library-station-" + p.station.id;
  const starting = () => working(key());
  return (
    <Tap
      depth="raised"
      id={key()}
      label={starting()
        ? t("Starting {title}", { title: p.station.title })
        : t("Play {title}", { title: p.station.title })}
      disabled={!!busy()}
      press={() =>
        void playFrom(
          key(),
          () => libraryStationQueue(p.station.id).then(playable),
          queueSourceForPage(p.station.title),
        )}
      hover={lift()}
      style={[motion, {
        minHeight: compact() ? 110 : 130,
        padding: compact() ? 11 : 14,
        gap: 11,
        justifyContent: "space-between",
        ...rounding.card,
        borderWidth: 1,
        borderColor: p.station.tint + "45",
        backgroundColor: ink.surface,
        backgroundImage: `linear-gradient(145deg, ${p.station.tint}55, ${ink.surface} 100%)`,
      }]}
    >
      <View style={[row, { justifyContent: "space-between" }]}>
        <Icon name="radio" size={24} color={ink.text} />
        <View style={{ alignSelf: "flex-end" }}>
          <PlayMark starting={starting()} />
        </View>
      </View>
      <Text style={[type.title, { fontSize: compact() ? 15 : 17, numberOfLines: 2 }]}>
        {p.station.title}
      </Text>
    </Tap>
  );
}

export function LibraryStations() {
  return (
    <Rail
      id="library-stations"
      title={t("Library stations")}
      mono
      items={stations()}
      keyOf={(station) => station.id}
      itemWidth={compact()
        ? 158
        : Math.min(214, Math.max(164, (mainWidth() - inset() * 2 - gap() * 3) / 4))}
      cell={(station) => <StationCard station={station} />}
    />
  );
}

const seedKinds = () => ([
  { id: "artist", title: t("Artist") },
  { id: "album", title: t("Album") },
  { id: "track", title: t("Song") },
  { id: "journey", title: t("Sonic journey") },
  { id: "genre", title: t("Genre") },
  { id: "mood", title: t("Mood") },
  { id: "style", title: t("Style") },
] as const satisfies readonly { id: MusicMixSeed["kind"]; title: string }[]);
const searchGroups = { artist: "music", album: "albums", track: "songs" } as const;
const seedLimit = 8;

type Choice = { id: string; title: string; note?: string; seed: MusicMixSeed };
type Lookup = { phase: "idle" | "loading" } | { phase: "ready"; choices: Choice[] } | {
  phase: "error";
  message: string;
};

function itemSeed(kind: MusicMixSeed["kind"]): kind is keyof typeof searchGroups {
  return kind === "artist" || kind === "album" || kind === "track";
}

export async function findSeeds(kind: MusicMixSeed["kind"], query: string): Promise<Choice[]> {
  if (kind === "journey") return findSeeds("track", query);
  if (!itemSeed(kind)) {
    const values = await musicSeedOptions(kind, query || undefined, seedLimit);
    return values.map((value) => ({ id: value, title: value, seed: { kind, value } }));
  }
  const model = await browse({
    view: "search",
    group: searchGroups[kind],
    q: query,
    limit: seedLimit,
  });
  const section = model.page?.search?.sections[0];
  if (!section) return [];
  return searchHits(model, section).flatMap((hit): Choice[] => {
    if (kind === "artist" && hit.kind === "title" && hit.item.kind === "artist") {
      return [{ id: hit.id, title: hit.item.title, seed: { kind, id: hit.id } }];
    }
    if (kind === "album" && hit.kind === "album") {
      return [{
        id: hit.id,
        title: hit.item.album.title,
        note: hit.item.artist.title,
        seed: { kind, id: hit.id },
      }];
    }
    if (kind === "track" && hit.kind === "track") {
      const id = trackId(hit.item);
      return [{
        id,
        title: hit.item.title,
        note: [hit.item.artist?.title, hit.item.album?.title].filter(Boolean).join(" · "),
        seed: { kind, id },
      }];
    }
    return [];
  });
}

const searches: Record<string, string> = {
  artist: later("Search by artist"),
  track: later("Search by track"),
  album: later("Search by album"),
  genre: later("Search by genre"),
  mood: later("Search by mood"),
};
const noSeeds: Record<string, string> = {
  artist: later("No artist seeds yet."),
  track: later("No track seeds yet."),
  album: later("No album seeds yet."),
  genre: later("No genre seeds yet."),
  mood: later("No mood seeds yet."),
};

export function BuildMix() {
  const selected = signal<MusicMixSeed["kind"]>("artist");
  const query = signal("");
  const retry = signal(0);
  const startKey = "build-mix";
  const journey = () => selected() === "journey";
  const first = signal<{ choice: Choice; version: number } | undefined>(undefined);
  const origin = computed(() => {
    const saved = first();
    return journey() && saved?.version === sessionVersion() ? saved?.choice : undefined;
  });
  const prompt = () =>
    journey()
      ? origin() ? t("Search for the last song") : t("Search for the first song")
      : said(searches[selected()]!);
  function resetJourney() {
    first.set(undefined);
    query.set("");
    result.set({ phase: "idle" });
  }
  const seedInFlight = signal("");
  const term = computed(() => query().trim());
  const search = computed(() => ({ kind: selected(), term: term(), version: sessionVersion() }));
  const result = signal<Lookup>({ phase: "idle" });
  const choices = () => {
    const value = result();
    return value.phase === "ready" ? value.choices : [];
  };
  const status = () => {
    const value = result();
    if (value.phase === "loading") return t("Searching…");
    if (value.phase === "error") return value.message;
    if (value.phase === "ready" && !value.choices.length) {
      return term() ? t("No matches. Try a different search.") : said(noSeeds[selected()]!);
    }
    return "";
  };

  effect(() => {
    const input = search();
    retry();
    if ((itemSeed(input.kind) || input.kind === "journey") && !input.term) {
      untracked(() => result.set({ phase: "idle" }));
      return;
    }
    untracked(() => result.set({ phase: "loading" }));
    let active = true;
    const current = () => active && input === untracked(search);
    const timer = setTimeout(() => {
      void findSeeds(input.kind, input.term).then(
        (choices) => {
          if (current()) result.set({ phase: "ready", choices });
        },
        (error) => {
          if (current()) {
            result.set({
              phase: "error",
              message: t("Could not search music. {error}", { error: describe(error) }),
            });
          }
        },
      );
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });

  function start(choice: Choice) {
    if (untracked(busy)) return;
    if (journey()) {
      const from = origin();
      if (!from) {
        resetJourney();
        first.set({ choice, version: sessionVersion() });
        return;
      }
      if (from.id === choice.id) return;
      seedInFlight.set(choice.id);
      void playFrom(
        startKey,
        async () => {
          const ids = await buildMixQueue({ kind: "journey", from: from.id, to: choice.id }, 12);
          if (!ids.length) {
            throw new Error(t("Choose two different songs with completed sonic analysis."));
          }
          return resolveQueueEntries(ids);
        },
        queueSourceForPage(from.title + " → " + choice.title),
      );
      return;
    }
    seedInFlight.set(choice.id);
    void playFrom(
      startKey,
      () => buildMixQueue(choice.seed).then(playable),
      queueSourceForPage(t("{title} mix", { title: choice.title })),
    );
  }

  return (
    <View style={{ marginTop: compact() ? 22 : 30, paddingHorizontal: inset(), gap: 10 }}>
      <View style={[row, { minHeight: 34, gap: 10 }]}>
        <Heading title={t("Build a mix")} mono />
        <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
        <Button
          small
          quiet
          id="open-mix-builder"
          label={t("Combine several")}
          press={() => openSection("Music", "Mix builder")}
        />
      </View>
      <View
        style={[row, {
          alignSelf: "flex-start",
          flexWrap: "wrap",
          gap: 4,
          maxWidth: "100%",
          padding: 4,
          ...rounding.card,
          backgroundColor: ink.surface,
          ...slab(),
        }]}
      >
        <Each of={seedKinds()} key={(kind) => kind.id}>
          {(kind) => (
            <Tap
              id={"mix-seed-kind-" + kind().id}
              label={kind().title}
              selected={selected() === kind().id}
              press={() => {
                if (journey() || kind().id === "journey") resetJourney();
                selected.set(kind().id);
              }}
              style={[center, {
                minHeight: 44,
                minWidth: compact() ? 60 : 75,
                paddingHorizontal: compact() ? 8 : 13,
                ...rounding.button,
                backgroundColor: selected() === kind().id ? ink.selected : ink.clear,
              }]}
            >
              <Text
                style={[type.label, { color: selected() === kind().id ? ink.accent : ink.text }]}
              >
                {kind().title}
              </Text>
            </Tap>
          )}
        </Each>
      </View>
      {journey()
        ? (
          <View style={[row, { minHeight: 44, gap: 10 }]}>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text accessibilityLiveRegion="polite" style={[type.label, { numberOfLines: 1 }]}>
                {origin()
                  ? t("From {title}", { title: origin()?.title ?? "" })
                  : t("Choose a first and last song")}
              </Text>
              <Text style={type.meta}>
                {origin()?.note || t("Heya finds songs that gradually connect the two sounds.")}
              </Text>
            </View>
            {origin()
              ? <Button small quiet label={t("Change start")} press={resetJourney} />
              : null}
          </View>
        )
        : null}
      <Input
        testID="mix-seed-search"
        accessibilityLabel={prompt()}
        value={query()}
        onChange={(e) => query.set(e.value)}
        onSubmit={() => retry.update((n) => n + 1)}
        placeholder={prompt()}
        focusVisibleStyle={ring()}
        style={{
          minHeight: 44,
          paddingHorizontal: 13,
          ...rounding.button,
          borderWidth: 1,
          borderColor: ink.rule,
          backgroundColor: ink.raised,
          color: ink.text,
        }}
      />
      {working(startKey) || status()
        ? (
          <View style={[row, { gap: 8, minHeight: 32 }]}>
            <Text accessibilityLiveRegion="polite" style={[type.meta, { flex: 1 }]}>
              {working(startKey) ? t("Starting…") : status()}
            </Text>
            {result().phase === "error"
              ? <Retry small quiet label={t("Retry")} press={() => retry.update((n) => n + 1)} />
              : null}
          </View>
        )
        : null}
      <Each of={choices()} key={(choice) => choice.seed.kind + "/" + choice.id}>
        {(choice) => (
          <Tap
            depth="raised"
            id={"mix-seed-" + choice().seed.kind + "-" + choice().id}
            label={[
              journey()
                ? origin()
                  ? t("Play a journey to {title}", { title: choice().title })
                  : t("Start from {title}", { title: choice().title })
                : t("Start a mix from {title}", { title: choice().title }),
              choice().note,
            ].filter(Boolean).join(", ")}
            disabled={!!busy() || origin()?.id === choice().id}
            press={() => start(choice())}
            style={[row, {
              minHeight: 44,
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 6,
              ...rounding.button,
              backgroundColor: ink.surface,
            }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={[type.label, { numberOfLines: 1 }]}>{choice().title}</Text>
              {choice().note
                ? <Text style={[type.meta, { numberOfLines: 1 }]}>{choice().note}</Text>
                : null}
            </View>
            <Icon
              name={journey() && !origin()
                ? "plus"
                : working(startKey) && seedInFlight() === choice().id
                ? "restart"
                : "play"}
              size={15}
              color={ink.accent}
            />
          </Tap>
        )}
      </Each>
    </View>
  );
}
