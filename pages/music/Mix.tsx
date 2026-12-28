// A mix: the card that opens it, and its page with the songs that Play plays.
import { hoursOf } from "../../library";
import { cleanup, computed, List, signal, Text, untracked, View } from "nsh";
import { capitals, ended, later, number, said, t } from "../../i18n";
import { fromSay } from "../../i18n/say";
import { type MixSongs, mixSongs } from "../../api/catalog";
import { describe, type Schema, sessionVersion } from "../../api/client";
import { lift, motion, saveSongs } from "../../components/Cards";
import { softEnds } from "../../components/Layout";
import { ColumnsButton } from "../../components/Columns";
import { Button, Second, Tap } from "../../components/Controls";
import { MixArt, type MixLook } from "../../components/MixArt";
import { playFrom } from "../../components/PlayFrom";
import { TrackHeader, TrackRow } from "../../components/Tracks";
import { TrackSelectionBar, useTrackSelection } from "../../components/TrackSelection";
import type { Playable } from "../../library";
import type { Art } from "../../model";
import { PlaylistName } from "../../components/SongTools";
import { current, openSection, type QueueSource, start, trackId } from "../../store";
import {
  compact,
  fill,
  ink,
  inset,
  mixPalettes,
  radius,
  reduceMotion,
  rounding,
  type,
} from "../../theme";
import { heroArt, PlaylistHero, usePlaylistBackdrop } from "./PlaylistHero";
import { PlayMark } from "./PlayMark";

/** A mix as its card and its page show it. */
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
  /** The same artist, wide, behind the head of the page. */
  backdrop?: Art;
  covers: readonly Art[];
  songs: () => Promise<Playable[]>;
  /** Why a song is in it, by the song's ID. */
  reasons: () => Promise<Map<string, string>>;
}

const eyebrows: Record<Schema["MixKind"], string> = {
  moment: later("For this time of day"),
  blend: later("Shared"),
  daily: later("Today"),
  favorites: later("Your favorites"),
  rediscover: later("Rediscover"),
  discovery: later("New to you"),
  genre: later("Genre"),
  mood: later("Mood"),
  decade: later("Decade"),
  artist: later("Artist"),
  sound: later("Sounds alike"),
  unplayed: later("Not played yet"),
  fresh: later("Just added"),
  surprise: later("Surprise"),
};

// The songs of a mix stay as they were first read, until the day turns or the
// listener asks for new mixes. The page and Play share them.
const lists = new Map<string, Promise<MixSongs>>();
export const forgetMixSongs = () => lists.clear();
function songsOf(mix: Schema["MixOption"]) {
  const key = [untracked(sessionVersion), new Date().toDateString(), mix.id, mix.expires_at].join();
  let list = lists.get(key);
  if (!list) {
    list = mix.available ? mixSongs(mix.id) : Promise.resolve({ songs: [], reasons: {} });
    lists.set(key, list);
    list.catch(() => lists.delete(key));
  }
  return list;
}

/** The reasons as sentences. One that most songs share is what the mix is about, so rows omit it. */
function reasonsOf({ songs, reasons }: MixSongs) {
  const texts = new Map<string, string>();
  const uses = new Map<string, number>();
  for (const [id, say] of Object.entries(reasons)) {
    const text = fromSay(say, "");
    if (!text) continue;
    texts.set(id, text);
    uses.set(text, (uses.get(text) ?? 0) + 1);
  }
  for (const [id, text] of texts) if (uses.get(text)! * 2 > songs.length) texts.delete(id);
  return texts;
}

export function serverMix(mix: Schema["MixOption"]): MixEntry {
  const path = (id: string, role: string, width: number) =>
    `/v1/items/${encodeURIComponent(id)}/artwork/${role}?w=${width}`;
  const { artist } = mix;
  return {
    id: mix.id,
    title: fromSay(mix.title_say, mix.title),
    eyebrow: said(eyebrows[mix.kind]),
    about: fromSay(mix.description_say, mix.description) || undefined,
    available: mix.available,
    picture: artist ? path(artist.item_id, artist.role, 640) : undefined,
    backdrop: artist ? path(artist.item_id, "backdrop", 1280) : undefined,
    covers: (mix.covers ?? []).map(({ id, role }) => path(id, role, role === "cover" ? 480 : 320)),
    songs: () => songsOf(mix).then(({ songs }) => songs),
    reasons: () => songsOf(mix).then(reasonsOf),
  };
}

const area = "mix/";
const mixArea = (id: string) => area + encodeURIComponent(id);
/** The mix that a music page shows, by its area. */
export const mixIn = (page: string) =>
  page.startsWith(area) ? decodeURIComponent(page.slice(area.length)) : undefined;
export const openMix = (id: string) => openSection("Music", mixArea(id));
const sourceOf = (mix: MixEntry): QueueSource => ({
  name: mix.title,
  open: () => {
    if (untracked(current).area !== mixArea(mix.id)) openMix(mix.id);
  },
});

const missing = later("Not enough music for this mix yet");

/** What stands on the card of a mix: its art and its name. */
function MixFace(p: { mix: MixEntry; look: MixLook; over?: boolean }) {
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
          backgroundImage:
            `linear-gradient(to bottom, ${ink.stage}00 25%, ${ink.stage}99 62%, ${ink.stage}d9 100%)`,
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
          {capitals(p.mix.eyebrow)}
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
              {said(missing)}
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
    ...rounding.card,
    backgroundImage: ink.artFallback,
    boxShadow: over() ? ink.coverRisen : ink.coverShadow,
    transitionProperty: "box-shadow",
    transitionDuration: reduceMotion() ? 0 : 140,
  });
  const play = () => {
    const { mix } = p;
    void playFrom(mix.songs, sourceOf(mix));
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
              label={t("Play {title}", { title: p.mix.title })}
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
              <PlayMark />
            </Tap>
          </View>
        )
        : (
          <View
            accessible
            testID={key()}
            accessibilityLabel={p.mix.title + ". " + said(missing)}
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
  const y = usePlaylistBackdrop(
    () => p.mix.backdrop,
    () => p.mix.picture ?? p.mix.covers[0],
    page.offsets.songs ?? 0,
  );
  const songs = signal<Playable[] | undefined>(undefined);
  const reasons = signal<ReadonlyMap<string, string>>(new Map());
  const failed = signal("");
  const typed = signal("");
  const naming = signal(false);
  let alive = true;
  cleanup(() => (alive = false));
  const load = () => {
    failed.set("");
    untracked(() => Promise.all([p.mix.songs(), p.mix.reasons()])).then(
      ([list, why]) => {
        if (!alive) return;
        reasons.set(why);
        songs.set(list);
      },
      (e) =>
        alive && failed.set(t("Could not load the songs. {describe}", { describe: describe(e) })),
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
  const save = (title: string) => saveSongs(title, untracked(all));
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <List
        testID="mix-page"
        each={shown()}
        keyExtractor={(song) => song.id}
        estimatedItemSize={62}
        style={{ flex: 1, maskImage: softEnds() }}
        contentOffset={{ y: page.offsets.songs ?? 0 }}
        scrollValue={y}
        onScroll={(e) => {
          page.offsets.songs = e.offset.y;
        }}
        contentStyle={{ paddingBottom: 30 }}
        header={
          <View>
            <PlaylistHero
              title={p.mix.title}
              eyebrow={capitals(t("Mix")) + "  ·  " + capitals(p.mix.eyebrow)}
              about={p.mix.about}
              tone={[p.mix.picture, ...p.mix.covers.slice(0, 2)]}
              art={
                <View
                  testID="mix-art"
                  style={{
                    width: heroArt(),
                    aspectRatio: 1,
                    flexShrink: 0,
                    ...rounding.card,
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
                {
                  label: capitals(t("Songs")),
                  value: songs() ? number(all().length) : "…",
                },
                ...(length() ? [{ label: capitals(t("Runtime")), value: hoursOf(length()) }] : []),
              ]}
              kind={t("this mix")}
              query={typed()}
              search={(text) => typed.set(text)}
              actions={
                <>
                  <Button
                    primary
                    wide
                    id="mix-play"
                    icon="play"
                    label={t("Play")}
                    disabled={!some()}
                    press={() => play()}
                  />
                  <Second
                    id="mix-shuffle"
                    icon="shuffle"
                    label={t("Shuffle")}
                    disabled={!some()}
                    press={() => p.shuffle(untracked(all), source())}
                  />
                  <Second
                    id="mix-save"
                    icon="plus"
                    label={t("Save as playlist")}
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
                  <Button small label={t("Retry")} press={load} />
                </View>
              )
              : !songs()
              ? (
                <Text
                  accessibilityState={{ busy: true }}
                  style={[type.mono, { color: ink.accent }]}
                >
                  {capitals(t("Loading songs…"))}
                </Text>
              )
              : !found()
              ? (
                <Text style={type.body}>
                  {some() ? t("No songs match this search.") : ended(said(missing))}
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
              reason={reasons().get(trackId(song()))}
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
            title={t("Save this mix as a playlist")}
            action={t("Save playlist")}
            initial={untracked(() => p.mix.title)}
            close={() => naming.set(false)}
            save={save}
          />
        )
        : null}
    </View>
  );
}
