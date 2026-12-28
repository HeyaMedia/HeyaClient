// The songs of a library whose file is damaged, for replacing them later.
import { computed, signal, Text, untracked, View } from "nsh";
import { time } from "../../library";
import { t } from "../../i18n";
import { type } from "../../theme";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { Badge, More, Notice, Part, Table } from "./parts";
import { Retry } from "../../components/Retry";

const pageSize = 50;
/** The server looks at the first ten minutes of a song. */
const looked = 600_000;

export function DamagedSongs(p: { library: string }) {
  const library = untracked(() => p.library);
  const page = signal<Awaited<ReturnType<typeof admin.unmeasuredSongs>> | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");

  async function load() {
    busy.set(true);
    error.set("");
    try {
      const shown = untracked(page)?.songs ?? [];
      const next = await admin.unmeasuredSongs(library, { offset: shown.length, limit: pageSize });
      page.set({ ...next, songs: [...shown, ...next.songs] });
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  void load();

  // A library without such songs does not need the section.
  const needed = computed(() => !!error() || !!page()?.total);
  const length = (ms: number) => time(Math.round(ms / 1000));
  return (
    <>
      {needed()
        ? (
          <Part id="damaged-songs-part" title={t("Damaged songs")}>
            <Text style={type.body}>
              {t(
                "Heya could not measure the sound of these songs, because their files are damaged. Some still play in part. A song leaves the list when you replace its file. Heya does not change these files.",
              )}
            </Text>
            {error()
              ? (
                <Notice
                  id="damaged-songs-error"
                  tone="poor"
                  text={error()}
                  action={
                    <Retry
                      small
                      id="damaged-songs-retry"
                      label={t("Retry")}
                      press={() => void load()}
                    />
                  }
                />
              )
              : null}
            <Table
              id="damaged-songs"
              long
              rows={page()?.songs ?? []}
              keyOf={(song) => song.file_id}
              empty={t("Loading songs…")}
              columns={[
                {
                  label: t("Song"),
                  flex: 2,
                  cell: (song) => (
                    <View style={{ gap: 2, minWidth: 0 }}>
                      <Text style={[type.title, { fontSize: 14, numberOfLines: 2 }]}>
                        {song.title ?? song.path.split("/").at(-1) ?? song.path}
                      </Text>
                      <Text style={[type.meta, { numberOfLines: 2 }]}>
                        {[song.artist, song.album].filter(Boolean).join("  ·  ")}
                      </Text>
                    </View>
                  ),
                },
                {
                  label: t("Readable"),
                  flex: 1.2,
                  cell: (song) => (
                    <Badge
                      label={song.decoded_ms
                        ? t("{part} of {whole}", {
                          part: length(song.decoded_ms),
                          whole: length(Math.min(song.duration_ms ?? song.decoded_ms, looked)),
                        })
                        : t("Nothing")}
                      tone={song.result === "unreadable" ? "poor" : "fair"}
                    />
                  ),
                },
                // FFmpeg's own words, for a search on the web.
                { label: t("Reason"), flex: 1.6, text: (song) => song.reason ?? "" },
                { label: t("Path"), flex: 2.4, text: (song) => song.path },
              ]}
            />
            {page()?.songs.length
              ? (
                <More
                  id="damaged-songs-more"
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
