// A mix: the card that opens it, and its page with the songs that Play plays.
import { cleanup, computed, List, signal, Text, untracked, View } from "nsh";
import { resolveQueueEntries } from "../../api/catalog";
import { describe, type Schema, sessionVersion } from "../../api/client";
import { listedMixQueue } from "../../api/music";
import { lift, motion } from "../../components/Cards";
import { ColumnsButton } from "../../components/Columns";
import { Button, Tap } from "../../components/Controls";
import { MixArt, type MixLook } from "../../components/MixArt";
import { playFrom, working } from "../../components/PlayFrom";
import { notify } from "../../components/Toast";
import { TrackHeader, TrackRow } from "../../components/Tracks";
import { TrackSelectionBar, useTrackSelection } from "../../components/TrackSelection";
import type { Playable } from "../../library";
import type { Art } from "../../model";
import { PlaylistName } from "../../player/Player";
import {
  createPlaylist,
  current,
  openPlaylist,
  openSection,
  type QueueSource,
  start,
  trackId,
} from "../../store";
import { compact, fill, ink, inset, mixPalettes, radius, type } from "../../theme";
import { PlaylistHero, spoken } from "./PlaylistHero";
import { PlayMark } from "./PlayMark";

/** A mix as its card and its page show it, from the server or the sample library. */
export interface MixEntry {
  id: string;
  title: string;
  /** What kind of mix it is, in a word or two. */
  eyebrow: string;
  /** What the mix is made of. */
  about?: string;
  available: boolean;
  /** The leading artist. */
  picture?: Art;
  covers: readonly Art[];
  songs: () => Promise<Playable[]>;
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

// The songs of a mix stay as they were first read, until the day turns or the
// listener asks for new mixes. The page and Play share them.
const lists = new Map<string, Promise<Playable[]>>();
export const forgetMixSongs = () => lists.clear();
function songsOf(mix: Schema["MixOption"]) {
  const key = [untracked(sessionVersion), new Date().toDateString(), mix.id, mix.expires_at].join();
  let list = lists.get(key);
  if (!list) {
    list = listedMixQueue(mix).then((ids) => ids.length ? resolveQueueEntries(ids) : []);
    lists.set(key, list);
    list.catch(() => lists.delete(key));
  }
  return list;
}

export function serverMix(mix: Schema["MixOption"]): MixEntry {
  const path = (id: string, role: string, width: number) =>
    `/v1/items/${encodeURIComponent(id)}/artwork/${role}?w=${width}`;
  // The API types get the leading artist with the server's next version.
  const { artist } = mix as { artist?: { item_id: string; role: string } | null };
  return {
    id: mix.id,
    title: mix.title,
    eyebrow: eyebrows[mix.kind],
    about: mix.description || undefined,
    available: mix.available,
    picture: artist ? path(artist.item_id, artist.role, 640) : undefined,
    covers: (mix.covers ?? []).map(({ id, role }) => path(id, role, 320)),
    songs: () => songsOf(mix),
  };
}

const area = "mix/";
export const mixArea = (id: string) => area + encodeURIComponent(id);
/** The mix that a music page shows, by its area. */
export const mixIn = (page: string) =>
  page.startsWith(area) ? decodeURIComponent(page.slice(area.length)) : undefined;
const openMix = (id: string) => openSection("Music", mixArea(id));
const sourceOf = (mix: MixEntry): QueueSource => ({
  name: mix.title,
  open: () => {
    if (untracked(current).area !== mixArea(mix.id)) openMix(mix.id);
  },
});

const missing = "Not enough music for this mix yet";

/** What stands on the card of a mix: its art and its name. */
export function MixFace(p: { mix: MixEntry; look: MixLook; over?: boolean }) {
  return (
    <View style={fill}>
      <View style={[fill, { opacity: p.mix.available ? 1 : 0.4 }]}>
        <MixArt
          id={"mix-" + p.mix.id}
          look={p.look}
          picture={p.mix.picture}
          covers={p.mix.covers}
          still={!p.over}
        />
      </View>
      <View
        style={[fill, {
          backgroundImage: `linear-gradient(to bottom, ${ink.stage}00 45%, ${ink.stage}66 100%)`,
        }]}
      />
      <View
        style={[fill, { padding: compact() ? 12 : 15, gap: 4, justifyContent: "flex-end" }]}
      >
        <Text
          style={[type.mono, {
            fontSize: 10,
            letterSpacing: 1.3,
            color: mixPalettes[p.look.palette].light,
            numberOfLines: 1,
          }]}
        >
          {p.mix.eyebrow.toUpperCase()}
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
          {p.mix.title}
        </Text>
        {p.mix.available
          ? null
          : (
            <Text style={[type.meta, { color: ink.onArt, fontSize: 12, numberOfLines: 2 }]}>
              {missing}
            </Text>
          )}
      </View>
    </View>
  );
}

/** The card opens the mix, and its round button plays it. */
export function MixCard(p: { mix: MixEntry; look: MixLook }) {
  const over = signal(false);
  const key = () => "mix-" + p.mix.id;
  const card = () => ({
    aspectRatio: 1,
    width: "100%" as const,
    overflow: "hidden" as const,
    borderRadius: radius.card,
    backgroundImage: ink.artFallback,
  });
  const play = () => {
    const { mix } = p;
    void playFrom(key(), mix.songs, sourceOf(mix));
  };
  return (
    <View>
      {p.mix.available
        ? (
          // The button lies on the card, not in it, so each is a control of its own.
          <View
            onMouseEnter={() => over.set(true)}
            onMouseLeave={() => over.set(false)}
            style={[motion, over() ? lift() : { opacity: 1, transform: "translateY(0px)" }]}
          >
            <Tap
              id={key()}
              label={p.mix.title + (p.mix.about ? ". " + p.mix.about : "")}
              press={() => openMix(p.mix.id)}
              hover={{ opacity: 1 }}
              style={card()}
            >
              <MixFace mix={p.mix} look={p.look} over={over()} />
            </Tap>
            <Tap
              id={"play-" + key()}
              label={(working(key()) ? "Starting " : "Play ") + p.mix.title}
              press={play}
              hover={{ transform: "scale(1.1)" }}
              style={[motion, {
                position: "absolute",
                top: compact() ? 4 : 8,
                right: compact() ? 4 : 8,
                padding: 5,
                borderRadius: radius.round,
              }]}
            >
              <PlayMark starting={working(key())} />
            </Tap>
          </View>
        )
        : (
          <View
            accessible
            testID={key()}
            accessibilityLabel={p.mix.title + ". " + missing}
            accessibilityState={{ disabled: true }}
            style={card()}
          >
            <MixFace mix={p.mix} look={p.look} />
          </View>
        )}
    </View>
  );
}

/** The page of a mix, laid out like a playlist. `shuffle` plays songs in random order. */
export function MixPage(p: {
  mix: MixEntry;
  look: MixLook;
  shuffle: (songs: Playable[], source: QueueSource) => void;
}) {
  const page = untracked(current);
  const songs = signal<Playable[] | undefined>(undefined);
  const failed = signal("");
  const typed = signal("");
  const naming = signal(false);
  let alive = true;
  cleanup(() => (alive = false));
  const load = () => {
    failed.set("");
    untracked(() => p.mix.songs()).then(
      (list) => alive && songs.set(list),
      (e) => alive && failed.set("Could not load the songs. " + describe(e)),
    );
  };
  queueMicrotask(load);
  const all = computed(() => songs() ?? []);
  const shown = computed(() => {
    const words = typed().toLowerCase().split(" ").filter(Boolean);
    if (!words.length) return all();
    return all().filter((song) => {
      const text = [song.title, song.subtitle, song.album?.title].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    });
  });
  const some = computed(() => all().length > 0);
  const found = computed(() => shown().length > 0);
  const length = computed(() => all().reduce((sum, song) => sum + song.duration, 0) * 1000);
  const selection = useTrackSelection(shown);
  const source = () => sourceOf(untracked(() => p.mix));
  // A song starts the whole mix at its place, also when a search shows a part.
  const play = (id?: string) => {
    const list = untracked(all);
    start(list, Math.max(0, list.findIndex((s) => s.id === id)), true, { source: source() });
  };
  const save = async (title: string) => {
    const list = untracked(all);
    const made = await createPlaylist(title, list.map(trackId));
    if (made.failure) return made.failure;
    notify("Saved " + list.length + " songs to " + made.name, {
      tone: "good",
      action: { label: "Open", run: () => openPlaylist(made.id!) },
    });
    return null;
  };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <List
        testID="mix-page"
        each={shown()}
        keyExtractor={(song) => song.id}
        estimatedItemSize={62}
        style={{ flex: 1 }}
        contentOffset={{ y: page.offsets.songs ?? 0 }}
        onScroll={(e) => {
          page.offsets.songs = e.offset.y;
        }}
        contentStyle={{ paddingBottom: 30 }}
        header={
          <View>
            <PlaylistHero
              title={p.mix.title}
              eyebrow={"MIX  ·  " + p.mix.eyebrow.toUpperCase()}
              about={p.mix.about}
              backdrop={all().slice(0, 12).find((song) => song.artist?.backdrop)?.artist?.backdrop}
              cover={p.mix.picture ?? p.mix.covers[0]}
              art={
                <View
                  testID="mix-art"
                  style={{
                    width: compact() ? 104 : 224,
                    aspectRatio: 1,
                    flexShrink: 0,
                    borderRadius: radius.card,
                    overflow: "hidden",
                  }}
                >
                  <MixArt
                    id={"mix-" + p.mix.id}
                    look={p.look}
                    picture={p.mix.picture}
                    covers={p.mix.covers}
                    still={false}
                  />
                </View>
              }
              facts={[
                { label: "SONGS", value: songs() ? all().length.toLocaleString() : "…" },
                ...(length() ? [{ label: "RUNTIME", value: spoken(length()) }] : []),
              ]}
              kind="mix"
              query={typed()}
              search={(text) => typed.set(text)}
              actions={
                <>
                  <Button
                    primary
                    id="mix-play"
                    icon="play"
                    label="Play"
                    disabled={!some()}
                    press={() => play()}
                  />
                  <Button
                    id="mix-shuffle"
                    icon="shuffle"
                    label="Shuffle"
                    disabled={!some()}
                    press={() => p.shuffle(untracked(all), source())}
                  />
                  <Button
                    id="mix-save"
                    icon="plus"
                    label="Save as playlist"
                    disabled={!some()}
                    press={() => naming.set(true)}
                  />
                </>
              }
            />
            <TrackSelectionBar
              selection={selection}
              inset={inset()}
              empty={!found()}
              extra={<ColumnsButton />}
            />
            <View style={{ paddingHorizontal: inset() }}>
              <TrackHeader showArt columns />
            </View>
          </View>
        }
        footer={
          <View style={{ paddingHorizontal: inset(), paddingTop: 16, alignItems: "flex-start" }}>
            {failed()
              ? (
                <View style={{ gap: 10, alignItems: "flex-start" }}>
                  <Text style={type.body}>{failed()}</Text>
                  <Button small label="Retry" press={load} />
                </View>
              )
              : !songs()
              ? (
                <Text
                  accessibilityState={{ busy: true }}
                  style={[type.mono, { color: ink.accent }]}
                >
                  LOADING SONGS…
                </Text>
              )
              : !found()
              ? (
                <Text style={type.body}>
                  {some() ? "No songs match this search." : missing + "."}
                </Text>
              )
              : null}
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
              selection={selection}
              press={() => play(song().id)}
            />
          </View>
        )}
      </List>
      {naming()
        ? (
          <PlaylistName
            title="Save this mix as a playlist"
            action="Save playlist"
            initial={untracked(() => p.mix.title)}
            close={() => naming.set(false)}
            save={save}
          />
        )
        : null}
    </View>
  );
}
