import { busy, playFrom, working } from "../../components/PlayFrom";
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { browse, hydrate, resolveQueueEntries } from "../../api/catalog";
import { describe, type Schema, sessionVersion } from "../../api/client";
import {
  buildMixQueue,
  type LibraryStation,
  libraryStationQueue,
  listedMixQueue,
  type MusicMixSeed,
  musicSeedOptions,
} from "../../api/music";
import { lift, motion } from "../../components/Cards";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Heading, Rail } from "../../components/Layout";
import { MixArt, type MixLook } from "../../components/MixArt";
import type { Art } from "../../model";
import { openSection, queueSourceForPage, trackId } from "../../store";
import {
  accentPresets,
  center,
  compact,
  fill,
  gap,
  ink,
  inset,
  mainWidth,
  mixPalettes,
  radius,
  reduceMotion,
  ring,
  row,
  type,
} from "../../theme";

import { searchHits } from "../SearchResults";
import { Retry } from "../../components/Retry";

async function playable(ids: string[]) {
  return ids.length ? (await hydrate(ids)).tracksOn("results") : [];
}

function PlayBadge(p: { starting: boolean }) {
  return (
    <View
      style={[center, {
        alignSelf: "flex-end",
        width: 35,
        height: 35,
        borderRadius: radius.round,
        backgroundColor: ink.artPill,
      }]}
    >
      <View
        style={p.starting && !reduceMotion()
          ? {
            animationName: "spin",
            animationDuration: 1000,
            animationTimingFunction: "linear",
            animationIterationCount: "infinite",
            animationFrameRate: 30,
          }
          : undefined}
      >
        <Icon name={p.starting ? "restart" : "play"} size={15} color={ink.onArt} />
      </View>
    </View>
  );
}

const eyebrows: Record<Schema["MixKind"], string> = {
  daily: "Today",
  favorites: "Your favorites",
  rediscover: "Rediscover",
  discovery: "New to you",
  genre: "Genre",
  mood: "Mood",
  decade: "Decade",
  artist: "Artist",
  sound: "Sounds alike",
  unplayed: "Not played yet",
  fresh: "Just added",
  surprise: "Surprise",
};

export const mixCard = () => ({
  aspectRatio: 1,
  width: "100%" as const,
  overflow: "hidden" as const,
  borderRadius: radius.card,
  backgroundImage: ink.artFallback,
});

/** What stands on the card of a mix: its art, its name and the play mark. */
export function MixFace(p: {
  id: string;
  title: string;
  eyebrow: string;
  /** Below the name, for a mix that cannot play. */
  note?: string;
  look: MixLook;
  picture?: Art;
  covers: readonly Art[];
  starting?: boolean;
}) {
  const over = signal(false);
  return (
    <View
      style={fill}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
    >
      <View style={[fill, { opacity: p.note ? 0.4 : 1 }]}>
        <MixArt id={p.id} look={p.look} picture={p.picture} covers={p.covers} still={!over()} />
      </View>
      <View
        style={[fill, {
          backgroundImage: `linear-gradient(to bottom, ${ink.stage}00 45%, ${ink.stage}66 100%)`,
        }]}
      />
      <View style={[fill, { padding: compact() ? 12 : 15, justifyContent: "space-between" }]}>
        {p.note ? <View /> : <PlayBadge starting={!!p.starting} />}
        <View style={{ gap: 4 }}>
          <Text
            style={[type.mono, {
              fontSize: 10,
              letterSpacing: 1.3,
              color: mixPalettes[p.look.palette].light,
              numberOfLines: 1,
            }]}
          >
            {p.eyebrow.toUpperCase()}
          </Text>
          <Text
            style={{
              fontSize: compact() ? 20 : 24,
              fontWeight: 800,
              letterSpacing: -0.65,
              color: ink.onArt,
              numberOfLines: 2,
            }}
          >
            {p.title}
          </Text>
          {p.note
            ? (
              <Text style={[type.meta, { color: ink.onArt, fontSize: 12, numberOfLines: 2 }]}>
                {p.note}
              </Text>
            )
            : null}
        </View>
      </View>
    </View>
  );
}

export function MixCard(p: { mix: Schema["MixOption"]; look: MixLook }) {
  const key = () => "mix-" + p.mix.id;
  const covers = computed(() =>
    (p.mix.covers ?? []).map(({ id, role }) =>
      `/v1/items/${encodeURIComponent(id)}/artwork/${role}?w=320`
    )
  );
  // The API types get the leading artist with the server's next version.
  const artist = () =>
    (p.mix as { artist?: { item_id: string; role: string } | null }).artist ?? undefined;
  const picture = computed(() =>
    artist() &&
    `/v1/items/${encodeURIComponent(artist()!.item_id)}/artwork/${artist()!.role}?w=640`
  );
  const missing = "Not enough music for this mix yet";
  const face = () => (
    <MixFace
      id={key()}
      title={p.mix.title}
      eyebrow={eyebrows[p.mix.kind]}
      note={p.mix.available ? undefined : missing}
      look={p.look}
      picture={picture()}
      covers={covers()}
      starting={working(key())}
    />
  );
  return (
    <>
      {p.mix.available
        ? (
          <Tap
            id={key()}
            label={(working(key()) ? "Starting " : "Play ") + p.mix.title +
              (p.mix.description ? ". " + p.mix.description : "")}
            disabled={!!busy()}
            press={() =>
              void playFrom(
                key(),
                () => listedMixQueue(p.mix).then(playable),
                queueSourceForPage(p.mix.title),
              )}
            hover={lift()}
            style={[motion, mixCard()]}
          >
            {face()}
          </Tap>
        )
        : (
          <View
            accessible
            testID={key()}
            accessibilityLabel={p.mix.title + ". " + missing}
            accessibilityState={{ disabled: true }}
            style={mixCard()}
          >
            {face()}
          </View>
        )}
    </>
  );
}

const stations = [
  { id: "library", title: "Library Radio", tint: accentPresets.violet.primary },
  { id: "deep_cuts", title: "Deep Cuts Radio", tint: accentPresets.teal.primary },
  { id: "time_travel", title: "Time Travel Radio", tint: accentPresets.amber.primary },
  { id: "random_album", title: "Random Album Radio", tint: accentPresets.rose.primary },
] satisfies { id: LibraryStation; title: string; tint: string }[];

function StationCard(p: { station: typeof stations[number] }) {
  const key = () => "library-station-" + p.station.id;
  const starting = () => working(key());
  return (
    <Tap
      id={key()}
      label={(starting() ? "Starting " : "Play ") + p.station.title}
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
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: p.station.tint + "45",
        backgroundColor: ink.surface,
        backgroundImage: `linear-gradient(145deg, ${p.station.tint}55, ${ink.surface} 100%)`,
      }]}
    >
      <View style={[row, { justifyContent: "space-between" }]}>
        <Icon name="radio" size={24} color={ink.text} />
        <PlayBadge starting={starting()} />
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
      foldable
      id="library-stations"
      title="Library stations"
      mono
      items={stations}
      keyOf={(station) => station.id}
      itemWidth={compact()
        ? 158
        : Math.min(214, Math.max(164, (mainWidth() - inset() * 2 - gap() * 3) / 4))}
      cell={(station) => <StationCard station={station} />}
    />
  );
}

const seedKinds = [
  { id: "artist", title: "Artist" },
  { id: "album", title: "Album" },
  { id: "track", title: "Track" },
  { id: "journey", title: "Sonic journey" },
  { id: "genre", title: "Genre" },
  { id: "mood", title: "Mood" },
  { id: "style", title: "Style" },
] as const satisfies readonly { id: MusicMixSeed["kind"]; title: string }[];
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
      ? origin() ? "Search for the last song" : "Search for the first song"
      : "Search by " + selected();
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
    if (value.phase === "loading") return "Searching…";
    if (value.phase === "error") return value.message;
    if (value.phase === "ready" && !value.choices.length) {
      return term() ? "No matches. Try a different search." : "No " + selected() + " seeds yet.";
    }
    return "";
  };

  effect(() => {
    const input = search();
    retry();
    if ((itemSeed(input.kind) || input.kind === "journey") && !input.term) {
      result.set({ phase: "idle" });
      return;
    }
    result.set({ phase: "loading" });
    let active = true;
    const current = () => active && input === untracked(search);
    const timer = setTimeout(() => {
      void findSeeds(input.kind, input.term).then(
        (choices) => {
          if (current()) result.set({ phase: "ready", choices });
        },
        (error) => {
          if (current()) {
            result.set({ phase: "error", message: "Could not search music. " + describe(error) });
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
            throw new Error("Choose two different songs with completed sonic analysis.");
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
      queueSourceForPage(choice.title + " mix"),
    );
  }

  return (
    <View style={{ marginTop: compact() ? 22 : 30, paddingHorizontal: inset(), gap: 10 }}>
      <View style={[row, { minHeight: 34, gap: 10 }]}>
        <Heading title="Build a mix" mono />
        <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
        <Button
          small
          quiet
          id="open-mix-builder"
          label="Combine several"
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
          borderRadius: radius.card,
          backgroundColor: ink.surface,
        }]}
      >
        <Each of={seedKinds} key={(kind) => kind.id}>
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
                borderRadius: radius.button,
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
                {origin() ? "From " + origin()?.title : "Choose a first and last song"}
              </Text>
              <Text style={type.meta}>
                {origin()?.note || "Heya finds songs that gradually connect the two sounds."}
              </Text>
            </View>
            {origin() ? <Button small quiet label="Change start" press={resetJourney} /> : null}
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
          borderRadius: radius.button,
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
              {working(startKey) ? "Starting…" : status()}
            </Text>
            {result().phase === "error"
              ? <Retry small quiet label="Retry" press={() => retry.update((n) => n + 1)} />
              : null}
          </View>
        )
        : null}
      <Each of={choices()} key={(choice) => choice.seed.kind + "/" + choice.id}>
        {(choice) => (
          <Tap
            id={"mix-seed-" + choice().seed.kind + "-" + choice().id}
            label={(journey()
              ? origin() ? "Play a journey to " : "Start from "
              : "Start a mix from ") + choice().title + (choice().note ? ", " + choice().note : "")}
            disabled={!!busy() || origin()?.id === choice().id}
            press={() => start(choice())}
            style={[row, {
              minHeight: 44,
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: radius.button,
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
