// The mix builder: up to ten songs, artists, albums or genres on top, the
// songs that the server picks from them below.
import { hoursOf } from "../../library";
import { cleanup, computed, effect, List, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { plural, t } from "../../i18n";
import { resolveQueueEntries } from "../../api/catalog";
import { describe, sessionVersion } from "../../api/client";
import { type MixPreview, type MixSeed, previewMix } from "../../api/music";
import { Button, Circle, Tap } from "../../components/Controls";
import { softEnds } from "../../components/Layout";
import { MenuButton } from "../../components/Menu";
import { Icon } from "../../components/Icon";
import { busy, playFrom } from "../../components/PlayFrom";
import { TrackHeader, TrackRow } from "../../components/Tracks";
import type { Playable } from "../../library";
import { PlaylistName } from "../../components/SongTools";
import { addToQueue, saveSongs } from "../../components/Cards";
import { playing, type QueueSource, start, trackId } from "../../store";
import {
  center,
  compact,
  ink,
  inset,
  radius,
  raised,
  ring,
  rounding,
  row,
  sunken,
  type,
} from "../../theme";

import { findSeeds } from "./Stations";

const most = 10;
interface Chosen {
  key: string;
  title: string;
  note: string;
  seed: MixSeed;
}
const lengths = () => [
  { id: "songs-25", label: t("25 songs"), size: { songs: 25 } },
  { id: "songs-50", label: t("50 songs"), size: { songs: 50 } },
  { id: "songs-100", label: t("100 songs"), size: { songs: 100 } },
  { id: "hours-1", label: t("About 1 hour"), size: { minutes: 60 } },
  { id: "hours-2", label: t("About 2 hours"), size: { minutes: 120 } },
  { id: "hours-4", label: t("About 4 hours"), size: { minutes: 240 } },
];
// The seeds stay while the app runs, so a visit to an artist does not lose them.
const seeds = signal<Chosen[]>([]);
const length = signal("songs-50");
const turn = signal(0);
let account = untracked(sessionVersion);

const add = (choice: Chosen) =>
  seeds.update((all) =>
    all.length >= most || all.some((s) => s.key === choice.key) ? all : [...all, choice]
  );

/** Songs, artists, albums and genres that match the words. */
async function find(words: string): Promise<Chosen[]> {
  const [tracks, artists, albums, genres] = await Promise.all([
    findSeeds("track", words),
    findSeeds("artist", words),
    findSeeds("album", words),
    findSeeds("genre", words),
  ]);
  const item = (kind: "track" | "artist" | "album", label: string) =>
  (
    c: { id: string; title: string; note?: string },
  ): Chosen => ({
    key: kind + "/" + c.id,
    title: c.title,
    note: [label, c.note].filter(Boolean).join("  ·  "),
    seed: { kind, id: c.id },
  });
  return [
    ...artists.slice(0, 3).map(item("artist", t("Artist"))),
    ...tracks.slice(0, 4).map(item("track", t("Song"))),
    ...albums.slice(0, 3).map(item("album", t("Album"))),
    ...genres.slice(0, 2).map((c): Chosen => ({
      key: "genre/" + c.id,
      title: c.title,
      note: t("Genre"),
      seed: { kind: "genre", value: c.title },
    })),
  ];
}

function SeedChip(p: { chosen: Chosen; songs?: number }) {
  return (
    <View
      style={[row, {
        gap: 2,
        minHeight: 40,
        maxWidth: "100%",
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: radius.round,
        backgroundColor: ink.selected,
      }]}
    >
      <Text style={[type.label, { flexShrink: 1, numberOfLines: 1 }]}>{p.chosen.title}</Text>
      <Text style={[type.meta, { marginLeft: 8, marginRight: 4 }]}>
        {p.songs === undefined
          ? p.chosen.note.split("  ·  ")[0]
          : plural(p.songs, "{n} song", "{n} songs")}
      </Text>
      <Circle
        id={"mix-remove-" + p.chosen.key}
        label={t("Remove {title}", { title: p.chosen.title })}
        icon="close"
        size={13}
        press={() => seeds.update((all) => all.filter((s) => s.key !== p.chosen.key))}
      />
    </View>
  );
}

function SeedSearch() {
  const query = signal("");
  const found = signal<Chosen[]>([]);
  const status = signal("");
  effect(() => {
    const words = query().trim();
    if (!words) {
      untracked(() => {
        found.set([]);
        status.set("");
      });
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      find(words).then((list) => {
        if (!active) return;
        found.set(list);
        status.set(list.length ? "" : t("Nothing in your library matches."));
      }, (e) => {
        if (active) status.set(t("Could not search. {describe}", { describe: describe(e) }));
      });
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const full = () => seeds().length >= most;
  const now = () => {
    const item = playing();
    if (item?.serverAudio?.kind !== "track") return;
    const id = trackId(item);
    return seeds().some((s) => s.key === "track/" + id) ? undefined : { id, title: item.title };
  };
  const choose = (choice: Chosen) => {
    add(choice);
    query.set("");
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Input
          testID="mix-search"
          accessibilityLabel={t("Add an artist, song, album or genre")}
          value={query()}
          onChange={(e) => query.set(e.value)}
          onSubmit={() => {
            const first = untracked(found)[0];
            if (first && !untracked(full)) choose(first);
          }}
          disabled={full()}
          placeholder={full()
            ? t("A mix takes up to ten. Remove one to add another.")
            : t("Add an artist, song, album or genre")}
          focusVisibleStyle={ring()}
          style={{
            flex: 1,
            minWidth: 220,
            minHeight: 44,
            paddingHorizontal: 14,
            color: ink.text,
            caretColor: ink.accent,
            placeholderColor: ink.muted,
            backgroundColor: ink.glass,
            ...sunken(),
            ...rounding.button,
          }}
        />
        {now() && !full()
          ? (
            <Button
              small
              quiet
              id="mix-add-playing"
              icon="plus"
              label={t("Add the song that is playing")}
              press={() =>
                choose({
                  key: "track/" + now()!.id,
                  title: now()!.title,
                  note: t("Song"),
                  seed: { kind: "track", id: now()!.id },
                })}
            />
          )
          : null}
      </View>
      {status() ? <Text accessibilityLiveRegion="polite" style={type.meta}>{status()}</Text> : null}
      {found().length
        ? (
          <View style={{ padding: 6, ...rounding.card, backgroundColor: ink.surface }}>
            <Each of={found()} key={(choice) => choice.key}>
              {(choice) => (
                <Tap
                  id={"mix-add-" + choice().key}
                  label={t("Add {title}, {note}", { title: choice().title, note: choice().note })}
                  disabled={full() || seeds().some((s) => s.key === choice().key)}
                  press={() => choose(choice())}
                  hover={{ backgroundColor: ink.raised }}
                  style={[row, {
                    minHeight: 44,
                    gap: 12,
                    paddingHorizontal: 10,
                    ...rounding.button,
                  }]}
                >
                  <Icon name="plus" size={14} color={ink.accent} />
                  <Text style={[type.label, { flexShrink: 1, numberOfLines: 1 }]}>
                    {choice().title}
                  </Text>
                  <Text style={[type.meta, { flex: 1, minWidth: 0, numberOfLines: 1 }]}>
                    {choice().note}
                  </Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
    </View>
  );
}

export function MixBuilder() {
  if (account !== untracked(sessionVersion)) {
    account = untracked(sessionVersion);
    seeds.set([]);
  }
  const mix = signal<{ asked: string; preview: MixPreview; songs: Playable[] } | undefined>(
    undefined,
  );
  const loading = signal(false);
  const failed = signal("");
  const again = signal(0);
  const naming = signal(false);
  let alive = true;
  cleanup(() => (alive = false));
  effect(() => {
    const chosen = seeds();
    const size = lengths().find((l) => l.id === length())!.size;
    const shuffle_seed = turn();
    again();
    // The load starts here on purpose, and this effect reads none of these.
    untracked(() => {
      failed.set("");
      loading.set(chosen.length > 0);
      if (!chosen.length) mix.set(undefined);
    });
    if (!chosen.length) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const preview = await previewMix({
          seeds: chosen.map((s) => s.seed),
          shuffle_seed,
          ...size,
        });
        const songs = await resolveQueueEntries(preview.songs.map((s) => s.id));
        if (!active || !alive) return;
        mix.set({ asked: chosen.map((s) => s.key).join(), preview, songs });
      } catch (e) {
        if (active && alive) {
          failed.set(t("Could not build the mix. {describe}", { describe: describe(e) }));
        }
      }
      if (active && alive) loading.set(false);
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const songs = computed(() => mix()?.songs ?? []);
  /** Songs from each seed, while the preview answers the seeds shown. */
  const counts = () => {
    const m = mix();
    return m && m.asked === seeds().map((s) => s.key).join() ? m.preview.seeds : undefined;
  };
  const name = () =>
    t("{seeds} mix", { seeds: seeds().slice(0, 3).map((s) => s.title).join(", ") });
  const source = (): QueueSource => ({ name: untracked(name), open: () => {} });
  const play = (id?: string) => {
    const list = untracked(songs);
    void playFrom(
      "mix-builder",
      () => Promise.resolve(list),
      (all) =>
        start(all, Math.max(0, all.findIndex((s) => s.id === id)), true, { source: source() }),
    );
  };
  const save = (title: string) => saveSongs(title, untracked(songs));
  const facts = () => {
    const m = mix();
    if (!m) return "";
    return [
      plural(m.songs.length, "{n} song", "{n} songs"),
      hoursOf(m.preview.duration_ms),
      m.preview.complete ? "" : t("Your library has no more that fit"),
    ].filter(Boolean).join("  ·  ");
  };
  const analysis = () => {
    const kind = mix()?.preview.analysis;
    return kind === "metadata"
      ? t("The sound of these is not analyzed yet, so Heya went by genre, artist and credits.")
      : kind === "partial"
      ? t(
        "The sound of some of these is not analyzed yet. For those, Heya went by genre, artist and credits.",
      )
      : "";
  };
  return (
    <>
      <List
        testID="mix-songs"
        each={songs()}
        keyExtractor={(song) => song.id}
        estimatedItemSize={62}
        style={{ flex: 1, maskImage: softEnds() }}
        contentStyle={{ paddingBottom: 30 }}
        header={
          <View style={{ paddingHorizontal: inset(), paddingTop: compact() ? 20 : 26, gap: 18 }}>
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.page}>{t("Mix builder")}</Text>
              <Text style={type.body}>
                {t(
                  "Choose up to ten artists, songs, albums or genres. Heya makes one mix that moves between them.",
                )}
              </Text>
            </View>
            {seeds().length
              ? (
                <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                  <Each
                    of={seeds()}
                    key={(s) => s.key}
                  >
                    {(s, i) => <SeedChip chosen={s()} songs={counts()?.[i()]?.songs} />}
                  </Each>
                </View>
              )
              : null}
            <SeedSearch />
            {seeds().length
              ? (
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  <Button
                    primary
                    small
                    id="mix-play"
                    icon="play"
                    label={t("Play")}
                    disabled={!songs().length || !!busy()}
                    press={() => play()}
                  />
                  <Button
                    small
                    id="mix-save"
                    icon="plus"
                    label={t("Save as playlist")}
                    disabled={!songs().length}
                    press={() =>
                      naming.set(true)}
                  />
                  <Button
                    small
                    quiet
                    id="mix-queue"
                    icon="queue"
                    label={t("Add to queue")}
                    disabled={!songs().length}
                    press={() => addToQueue(untracked(songs))}
                  />
                  <Button
                    small
                    quiet
                    id="mix-again"
                    icon="shuffle"
                    label={t("Other songs")}
                    disabled={loading()}
                    press={() => turn.update((n) => n + 1)}
                  />
                  <View style={{ flex: 1 }} />
                  <MenuButton
                    testID="mix-length"
                    accessibilityLabel={t("Length: {label}", {
                      label: lengths().find((l) => l.id === length())!.label,
                    })}
                    items={lengths().map(({ id, label }) => ({
                      id,
                      label,
                      checked: id === length(),
                    }))}
                    onSelect={(e) => length.set(e.id)}
                    style={[row, center, {
                      minHeight: 40,
                      gap: 8,
                      paddingHorizontal: 12,
                      ...rounding.button,
                      backgroundColor: ink.glass,
                      ...raised(),
                    }]}
                  >
                    <Text style={[type.label, { fontSize: 13 }]}>
                      {lengths().find((l) => l.id === length())!.label}
                    </Text>
                    <View style={{ transform: [{ rotate: "90deg" }] }}>
                      <Icon name="right" size={13} color={ink.muted} />
                    </View>
                  </MenuButton>
                </View>
              )
              : null}
            {seeds().length
              ? (
                <View style={{ gap: 4 }}>
                  <Text testID="mix-facts" accessibilityLiveRegion="polite" style={type.meta}>
                    {loading() ? t("Picking songs…") : failed() ? "" : facts()}
                  </Text>
                  {analysis() ? <Text style={type.meta}>{analysis()}</Text> : null}
                </View>
              )
              : null}
            {songs().length ? <TrackHeader showArt columns /> : null}
          </View>
        }
        footer={
          <View style={{ paddingHorizontal: inset(), paddingTop: 16, alignItems: "flex-start" }}>
            {failed()
              ? (
                <View style={{ gap: 10, alignItems: "flex-start" }}>
                  <Text style={type.body}>{failed()}</Text>
                  <Button
                    small
                    label={t("Retry")}
                    press={() =>
                      again.update((n) => n + 1)}
                  />
                </View>
              )
              : seeds().length && mix() && !loading() && !songs().length
              ? <Text style={type.body}>{t("No songs fit. Add another artist or genre.")}</Text>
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
            initial={untracked(name)}
            close={() => naming.set(false)}
            save={save}
          />
        )
        : null}
    </>
  );
}
