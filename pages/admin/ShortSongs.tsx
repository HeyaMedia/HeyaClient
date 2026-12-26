// The songs of a library whose file is much shorter than the matched record.
import { computed, signal, Text, untracked, View } from "nsh";
import { plural, t, tx } from "../../i18n";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { notify } from "../../components/Toast";
import * as admin from "../../api/admin";
import type { ShortSong, ShortSongGroup } from "../../api/admin";
import { describe } from "../../api/client";
import { Badge, Choices, More, Notice, Part, Table } from "./parts";
import { Retry } from "../../components/Retry";

const pageSize = 50;
const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600
    ? Math.floor(s / 3600) + ":" + two(Math.floor(s / 60) % 60) + ":" + two(s % 60)
    : Math.floor(s / 60) + ":" + two(s % 60);
};

export function ShortSongs(p: { library: string }) {
  const library = untracked(() => p.library);
  const group = signal<"" | ShortSongGroup>("");
  const hidden = signal(false);
  const page = signal<Awaited<ReturnType<typeof admin.shortSongs>> | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");
  let turn = 0;

  async function load(reset = false) {
    const mine = ++turn;
    busy.set(true);
    error.set("");
    try {
      const shown = reset ? [] : untracked(page)?.songs ?? [];
      const next = await admin.shortSongs(library, {
        group: untracked(group) || undefined,
        hidden: untracked(hidden) || undefined,
        offset: shown.length,
        limit: pageSize,
      });
      if (mine === turn) page.set({ ...next, songs: [...shown, ...next.songs] });
    } catch (e) {
      if (mine === turn) error.set(describe(e));
    } finally {
      if (mine === turn) busy.set(false);
    }
  }
  void load();

  async function hide(song: ShortSong, on: boolean) {
    try {
      await admin.hideShortSong(library, song.file_id, on);
    } catch (e) {
      return notify(describe(e), { tone: "poor" });
    }
    notify(
      on
        ? t("Hid {title}", { title: song.title })
        : t("{title} is listed again", { title: song.title }),
      {
        action: on ? { label: t("Undo"), run: () => void hide(song, false) } : undefined,
      },
    );
    await load(true);
  }

  const counts = () => page()?.counts;
  const all = () => {
    const c = counts();
    return c ? c.ends_early + c.shorter + c.unchecked : 0;
  };
  // A library without such songs does not need the section.
  const needed = computed(() => !!error() || all() > 0 || !!counts()?.hidden);
  const filters = () => [
    { id: "", label: t("All {all}", { all: all() }) },
    {
      id: "ends_early",
      label: t("Ends early {endsEarly}", { endsEarly: counts()?.ends_early ?? 0 }),
    },
    { id: "shorter", label: t("Only shorter {shorter}", { shorter: counts()?.shorter ?? 0 }) },
    ...(counts()?.unchecked
      ? [{
        id: "unchecked",
        label: t("Not checked yet {unchecked}", { unchecked: counts()!.unchecked }),
      }]
      : []),
  ];
  return (
    <>
      {needed()
        ? (
          <Part id="short-songs-part" title={t("Songs shorter than their record")}>
            <Text style={type.body}>
              {t(
                "“Ends early” stops while the music is still loud, so the file may be cut off. “Only shorter” fades out or ends in silence, and is often another version of the song. Heya does not change these files.",
              )}
            </Text>
            <View style={[row, { gap: 16, flexWrap: "wrap" }]}>
              <Choices
                id="short-songs-group"
                items={filters()}
                value={group()}
                choose={(id) => {
                  group.set(id as "" | ShortSongGroup);
                  void load(true);
                }}
              />
              {counts()?.hidden
                ? (
                  <Button
                    small
                    quiet
                    id="short-songs-hidden"
                    label={hidden()
                      ? t("Leave out hidden")
                      : plural(counts()!.hidden, "Show {n} hidden song", "Show {n} hidden songs")}
                    press={() => {
                      hidden.set(!untracked(hidden));
                      void load(true);
                    }}
                  />
                )
                : null}
            </View>
            {error()
              ? (
                <Notice
                  id="short-songs-error"
                  tone="poor"
                  text={error()}
                  action={
                    <Retry
                      small
                      id="short-songs-retry"
                      label={t("Retry")}
                      press={() => void load(true)}
                    />
                  }
                />
              )
              : null}
            <Table
              id="short-songs"
              long
              rows={page()?.songs ?? []}
              keyOf={(song) => song.file_id}
              empty={busy() ? t("Loading songs…") : t("No songs in this group.")}
              columns={[
                {
                  label: t("Song"),
                  flex: 2,
                  cell: (song) => (
                    <View style={{ gap: 2, minWidth: 0 }}>
                      <Text style={[type.title, { fontSize: 14, numberOfLines: 2 }]}>
                        {song.title}
                      </Text>
                      <Text style={[type.meta, { numberOfLines: 2 }]}>
                        {song.artist + "  ·  " + song.album}
                      </Text>
                    </View>
                  ),
                },
                {
                  label: t("File"),
                  figure: true,
                  flex: 0.6,
                  text: (song) => clock(song.duration_ms),
                },
                {
                  label: t("Record"),
                  figure: true,
                  flex: 0.6,
                  text: (song) => clock(song.record_length_ms),
                },
                {
                  label: tx("how the sound of a song ends", "Ending"),
                  flex: 1.1,
                  cell: (song) => (
                    <Badge
                      label={song.hidden
                        ? t("Hidden")
                        : song.group === "ends_early"
                        ? t("Ends early")
                        : song.group === "shorter"
                        ? t("Only shorter")
                        : t("Not checked yet")}
                      tone={!song.hidden && song.group === "ends_early" ? "fair" : "quiet"}
                    />
                  ),
                },
                { label: t("Path"), flex: 2.4, text: (song) => song.path },
              ]}
              actionsWidth={84}
              actions={(song) => (
                <Button
                  small
                  quiet
                  id={"short-song-hide-" + song.file_id}
                  label={song.hidden ? t("Show") : t("Hide")}
                  press={() => void hide(song, !song.hidden)}
                />
              )}
            />
            {page()?.songs.length
              ? (
                <More
                  id="short-songs-more"
                  more={page()!.songs.length < page()!.total}
                  busy={busy()}
                  press={() => void load()}
                />
              )
              : null}
          </Part>
        )
        : null}
    </>
  );
}
