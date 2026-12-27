// The tab for nerds in Song information: what the audio engine measures and decides. Nothing is
// asked while it is not open.
import { cleanup, computed, effect, signal, Text, View } from "nsh";
import { capitals, number, t, tx } from "../i18n";
import type { Schema } from "../api/client";
import { type Analysis, analysis } from "../api/music";
import { bytes, type Playable, time } from "../library";
import { ink, row, type } from "../theme";
import { Tip } from "../components/Controls";
import {
  type ChangeReason,
  type EngineFacts,
  engineFacts,
  type SongChange,
  watchEngine,
} from "./engineFacts";

export interface Group {
  id: string;
  title: string;
  rows: [string, string][];
  note?: string;
}

const signed = (n: number, digits: number) => {
  const text = number(Math.abs(n), digits);
  // A minus of the same width as the plus, so the figures stay where they are.
  return (Number(n.toFixed(digits)) < 0 ? "−" : "+") + text;
};
const db = (n?: number | null) => n == null ? "" : signed(n, 1) + " dB";
/** To the tenth: the ends of a song are about less than a second. */
const clock = (ms?: number | null) => {
  if (ms == null) return "";
  const tenths = Math.round(ms / 100);
  const part = number((tenths % 10) / 10, 1).slice(1);
  return time(Math.floor(tenths / 10)) + part;
};
const seconds = (ms?: number | null) => ms == null ? "" : t("{n} s", { n: number(ms / 1000, 1) });
/** How much faster or slower: 1.04 is "+4.0 %". */
const stretch = (speed: number) => signed((speed - 1) * 100, 1) + " %";

function wayText(change: SongChange) {
  const ways: Record<SongChange["way"], string> = {
    cut: tx("how one song follows another", "One after the other"),
    gapless: tx("how one song follows another", "Without a gap"),
    seconds: t("Crossfade"),
    mixramp: "MixRamp",
    dj: t("DJ mix"),
  };
  return ways[change.way];
}

export function reasonText(reason?: ChangeReason) {
  if (!reason) return "";
  switch (reason.code) {
    case "same_album":
      return t("Both songs are from the same album.");
    case "tempos_apart":
      return t("The tempos are too far apart: {song} and {next} BPM.", {
        song: number(reason.song, 0),
        next: number(reason.next, 0),
      });
    case "no_steady_beat":
      return reason.which === "song"
        ? t("The song that ends has no steady beat.")
        : t("The song that begins has no steady beat.");
    case "beats_not_measured":
      return reason.which === "song"
        ? t("The beats of the song that ends are not measured yet.")
        : t("The beats of the song that begins are not measured yet.");
    case "no_place":
      return t("No place in the two songs fits a mix.");
    case "dj_off":
      return t("DJ mixing is off.");
    case "ends_not_measured":
      return reason.which === "song"
        ? t("The end of the first song is not measured yet.")
        : t("The beginning of the next song is not measured yet.");
    case "chosen":
      return t("You chose a fixed length.");
    case "skipped":
      return t("You chose the song yourself.");
    case "off":
      return t("Crossfade is off.");
  }
}

function changeGroup(id: string, title: string, change?: SongChange): Group {
  const dj = change?.dj;
  return {
    id,
    title,
    rows: [
      [tx("the other song of a change", "Song"), change?.title ?? ""],
      [tx("how one song follows another", "Way"), change ? wayText(change) : ""],
      [tx("how long two songs sound together", "Overlap"), seconds(change?.overlapMs)],
      [tx("where in the song", "Begins at"), clock(change?.atMs)],
      [
        t("Tempos"),
        dj ? number(dj.song, 1) + " → " + number(dj.next, 1) + " BPM" : "",
      ],
      [tx("how much faster a song is played", "Stretch"), dj ? stretch(dj.speed) : ""],
      [t("Beats together"), dj ? number(dj.beats) : ""],
      [t("Basses change at"), clock(dj?.bassAtMs)],
    ],
    note: reasonText(change?.reason),
  };
}

const from = {
  disk: () => t("This device"),
  network: () => tx("where the sound comes from", "Network"),
};

/** Everything that is known, in groups. A row or a group without anything is left out, or stays
 * empty in its place with `all`. */
export function engineGroups(
  p: {
    facts?: EngineFacts;
    loudness?: Schema["Loudness"] | null;
    analysis?: Analysis;
    all?: boolean;
  },
): Group[] {
  const f = p.facts ?? {};
  const song = p.loudness?.measured;
  const album = p.loudness?.measured_album;
  const groups: Group[] = [
    {
      id: "mixing",
      title: t("DJ mix now"),
      rows: [
        [tx("how fast a song plays", "Speed"), f.mixing ? stretch(f.mixing.speed) : ""],
        [
          tx("a beat of the music", "Beat"),
          f.mixing?.beat != null && f.mixing.beats != null
            ? t("{n} of {total}", { n: f.mixing.beat, total: f.mixing.beats })
            : "",
        ],
        [t("Own tempo in"), seconds(f.mixing?.backInMs)],
      ],
    },
    changeGroup("next", t("Next change"), f.next),
    changeGroup("last", t("Last change"), f.last),
    {
      id: "loudness",
      title: tx("how loud a song is", "Loudness"),
      rows: [
        [t("Song"), song ? number(song.integrated_lufs, 1) + " LUFS" : ""],
        [t("Album"), album ? number(album.integrated_lufs, 1) + " LUFS" : ""],
        [t("True peak"), song ? number(song.true_peak_dbtp, 1) + " dBTP" : ""],
        [tx("how much louder the sound is made", "Gain"), db(f.gainDb ?? p.loudness?.gain_db)],
        [
          tx("how loud the sound is at this moment", "Level now"),
          f.levelDb != null ? number(f.levelDb, 1) + " dBFS" : "",
        ],
      ],
    },
    {
      id: "source",
      title: t("Source and buffer"),
      rows: [
        [tx("where the sound comes from", "Source"), f.source ? from[f.source.from]() : ""],
        [t("Size"), f.source?.bytes ? bytes(f.source.bytes) : ""],
        [
          tx("how much of a file is loaded", "Loaded"),
          f.source?.loaded != null ? Math.floor(f.source.loaded * 100) + " %" : "",
        ],
        [
          tx("sound that is ready to play", "Buffer"),
          f.buffer?.ms != null ? t("{n} ms", { n: number(Math.round(f.buffer.ms)) }) : "",
        ],
        [
          tx("moments without sound", "Dropouts"),
          f.buffer?.dropouts != null
            ? f.buffer.dropouts ? number(f.buffer.dropouts) : tx("no dropouts", "None")
            : "",
        ],
      ],
    },
    {
      id: "music",
      title: t("Tempo and key"),
      rows: [
        [t("Tempo"), p.analysis?.bpm ? number(p.analysis.bpm, 1) + " BPM" : ""],
        [t("Key"), p.analysis?.key ?? ""],
      ],
    },
    {
      id: "ends",
      title: t("Ends of the song"),
      rows: [
        [t("Sound begins"), clock(f.ends?.soundStartMs)],
        [t("Faded in at"), clock(f.ends?.fadeInEndMs)],
        [t("Fades out from"), clock(f.ends?.fadeOutStartMs)],
        [t("Sound ends"), clock(f.ends?.soundEndMs)],
      ],
    },
  ];
  if (p.all) return groups;
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter(([, value]) => value) }))
    .filter((g) => g.rows.length);
}

const LINE = { lineHeight: 17, numberOfLines: 1 };
/** The room for the reason of a change, so that a longer one moves nothing. */
const NOTE = { fontSize: 12.5, lineHeight: 18, height: 54, numberOfLines: 3 };

function GroupView(p: { group: Group }) {
  return (
    <View testID={"engine-" + p.group.id} style={{ gap: 7 }}>
      <Text style={[type.label, { fontSize: 13, color: ink.text, numberOfLines: 1 }]}>
        {p.group.title}
      </Text>
      <Each of={p.group.rows} key={([name]) => name}>
        {(one) => (
          <View
            accessible
            accessibilityLabel={one()[0] + ": " + (one()[1] || t("Unknown"))}
            tooltip={one()[1].length > 18 ? <Tip label={one()[1]} /> : undefined}
            style={[row, { gap: 12 }]}
          >
            <Text style={[type.mono, { width: 124, ...LINE, fontSize: 10.5 }]}>
              {capitals(one()[0])}
            </Text>
            {/* Figures of one width, so nothing moves while they change. */}
            <Text
              style={[type.mono, {
                flex: 1,
                minWidth: 0,
                ...LINE,
                fontSize: 12,
                letterSpacing: 0,
                color: one()[1] ? ink.secondary : ink.muted,
              }]}
            >
              {one()[1] || "–"}
            </Text>
          </View>
        )}
      </Each>
      {p.group.id === "next" || p.group.id === "last"
        ? <Text style={[type.meta, NOTE]}>{p.group.note ?? ""}</Text>
        : null}
    </View>
  );
}

/** The changes of songs on top, with what mixes now beside them, and the rest below. */
const LAYOUT = [["next"], ["last"], ["mixing", "music"], ["loudness"], ["source"], ["ends"]];

export function EngineDetails(
  p: { item: Playable; loudness?: Schema["Loudness"] | null; columns: number },
) {
  const profile = signal<Analysis | undefined>(undefined);
  cleanup(watchEngine());
  const id = computed(() => p.item.id);
  effect(() => {
    const song = id();
    let wanted = true;
    queueMicrotask(() => {
      if (wanted) profile.set(undefined);
    });
    void analysis(song).then((found) => {
      if (wanted) profile.set(found);
    }, () => {});
    return () => {
      wanted = false;
    };
  });
  const known = () => ({
    facts: engineFacts(),
    loudness: p.loudness,
    analysis: profile(),
  });
  const groups = computed(() => engineGroups({ ...known(), all: true }));
  const some = computed(() => engineGroups(known()).length > 0);
  const lines = () =>
    Array.from(
      { length: Math.ceil(LAYOUT.length / p.columns) },
      (_, i) => LAYOUT.slice(i * p.columns, (i + 1) * p.columns),
    );
  return (
    <View testID="engine-details" style={{ gap: 20 }}>
      {some()
        ? (
          <Each of={lines()} key={(line) => line.join()}>
            {(line) => (
              <View style={[row, { gap: 28, alignItems: "flex-start" }]}>
                <Each of={line()} key={(ids) => ids.join()}>
                  {(ids) => (
                    <View style={{ flex: 1, minWidth: 0, gap: 18 }}>
                      <Each of={ids()} key={(id) => id}>
                        {(id) => <GroupView group={groups().find((g) => g.id === id())!} />}
                      </Each>
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Each>
        )
        : <Text style={type.meta}>{t("The details show once the song plays.")}</Text>}
    </View>
  );
}
