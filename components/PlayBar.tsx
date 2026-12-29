// The cards under a movie's or an episode's hero. Audio, subtitles, version and
// episode open a menu when there is something to choose; the rest is text.
import { signal, untracked } from "nsh";
import { plural, t } from "../i18n";
import { fromServer } from "../i18n/server";

import { describe } from "../api/client";
import { languageRules, type RuleTarget, setLanguageRule } from "../api/languages";
import { type ServerItem } from "../api/library";
import { channelName, codecName, trackLabel, trackNote } from "../api/play";
import { type ItemTracks, saveTrack } from "../api/tracks";
import type { MediaFile, Stream } from "../model";
import { current } from "../store";
import { preferredEdition } from "../preferences";
import { type Cell, MediaFacts } from "./Tiles";
import { useLanguageChoices } from "./LanguagePicks";
import { notify } from "./Toast";

export type PlayCell = Cell;

const same = "same";
const known = (s: Stream) => !!s.language && s.language !== "UND";
const commentary = (s: Stream) => /commentary|コメンタリー/i.test(s.title ?? "");

const trackFacts = (s?: Stream) => [s?.codec, s?.channels].filter(Boolean).join(" · ");

/**
 * The cells for one file's picture, sound and subtitles. A choice of a language is the
 * title's rule on the server, the same one that a switch in the player changes: Play and
 * every later episode follow it.
 */
export function mediaCells(p: {
  target: RuleTarget;
  /** The movie or the episode on the server, which keeps an exact track. */
  item?: string;
  file?: MediaFile;
  /** What the server would play, once it says so. */
  tracks?: ItemTracks;
  /** The cell that chooses a version, when the title has several. */
  versions?: Pick<PlayCell, "id" | "items" | "choose">;
}): PlayCell[] {
  const file = p.file;
  if (!file) return [];
  const list = useLanguageChoices()();
  const rule = languageRules()?.find((r) => r.id === p.target.id);
  const save = (change: Parameters<typeof setLanguageRule>[1]) =>
    void setLanguageRule(p.target, change).catch((e) =>
      notify(t("The choice was not saved. {describe}", { describe: describe(e) }), { tone: "poor" })
    );
  const exact = p.item && p.tracks;
  const keep = (change: Parameters<typeof saveTrack>[2]) =>
    void saveTrack(p.item!, p.tracks!.file_id, change).catch((e) =>
      notify(t("The choice was not saved. {describe}", { describe: describe(e) }), { tone: "poor" })
    );
  /** The file's own tracks: two of one language stay apart. */
  const rows = (kind: "audio" | "subtitles", list: ItemTracks["audio_tracks"], on: boolean) =>
    list.filter((entry) => !entry.commentary).map((entry) => ({
      id: String(entry.id),
      label: trackLabel(entry, kind),
      note: trackNote(entry),
      checked: on && !!entry.selected,
    }));
  const code = (kind: "audio" | "subtitles", language: string) =>
    list[kind].find((l) => l.label === language)?.code;
  const label = (kind: "audio" | "subtitles", value: string) =>
    list[kind].find((l) => l.code === value)?.label;
  const languages = (kind: "audio" | "subtitles", streams: Stream[]) =>
    [...new Set(streams.filter(known).map((s) => s.language))]
      .flatMap((name) => {
        const id = code(kind, name);
        return id ? [{ id, name, label: fromServer(name) }] : [];
      });
  const cells: PlayCell[] = [];
  if (file.resolution || p.versions) {
    cells.push({
      label: t("Video"),
      value: file.resolution || t("Unknown"),
      note: [file.video.split(" ")[0], file.hdr].filter(Boolean).join(" · "),
      ...p.versions,
    });
  }

  const sounds = file.audio.filter((a) => !commentary(a));
  const chosen = rule?.audio
    ? sounds.find((a) => a.language === label("audio", rule.audio!))
    : undefined;
  const taken = p.tracks?.audio_tracks.find((entry) => entry.selected);
  const sound = taken
    ? {
      language: label("audio", taken.language) ?? "",
      codec: codecName(taken.codec),
      channels: channelName(taken.channels),
    }
    : chosen ?? sounds.find((a) => a.default) ?? sounds[0] ?? file.audio[0];
  if (sound?.codec) {
    const items = languages("audio", sounds).map((i) => ({
      ...i,
      note: trackFacts(sounds.find((a) => a.language === i.name)),
    }));
    const own = p.tracks?.remembered.audio ?? false;
    const all = exact ? rows("audio", exact.audio_tracks, own) : [];
    cells.push({
      label: t("Audio"),
      value: known(sound) ? fromServer(sound.language) : sound.codec,
      note: [known(sound) ? sound.codec : "", sound.channels].filter(Boolean).join(" · "),
      ...(all.length > 1
        ? {
          id: "bar-audio",
          items: [{ id: same, label: t("As in Settings"), checked: !own }, ...all],
          choose: (id: string) => keep({ audio_track: id === same ? null : Number(id) }),
        }
        : items.length > 1 && !exact
        ? {
          id: "bar-audio",
          items: [
            { id: same, label: t("As in Settings"), checked: !rule?.audio },
            ...items.map((i) => ({ ...i, checked: i.id === rule?.audio })),
          ],
          choose: (id: string) => save({ audio: id === same ? null : id, commentary: null }),
        }
        : {}),
    });
  }

  const texts = languages("subtitles", file.subtitles);
  const wanted = rule?.subtitles ?? undefined;
  const text = p.tracks?.subtitle_tracks.find((entry) => entry.selected);
  const held = text
    ? {
      label: fromServer(label("subtitles", text.language)) ?? trackLabel(text, "subtitles"),
    }
    : texts.find((entry) => entry.id === wanted);
  // A title from a list comes without its subtitle tracks. Its own answer brings them.
  const unknown = !!p.item && !p.tracks && !file.subtitles.length;
  const none = p.tracks ? !p.tracks.subtitle_tracks.length : !file.subtitles.length;
  const forced = file.subtitles.some((s) => s.forced || /signs|forced/i.test(s.title ?? ""));
  const own = p.tracks?.remembered.subtitles ?? false;
  cells.push({
    label: t("Subtitles"),
    value: unknown
      ? "…"
      : none
      ? t("None")
      : text?.forced
      ? t("Signs only")
      : held
      ? held.label
      : p.tracks || wanted === "off"
      ? t("Off")
      : t("Automatic"),
    note: none
      ? undefined
      : text
      ? trackNote(text)
      : wanted && !["off", "forced"].includes(wanted) && !held
      ? t("No {label}", { label: fromServer(label("subtitles", wanted)) ?? wanted })
      : held || p.tracks || wanted === "off"
      ? undefined
      : texts.length > 1
      ? plural(texts.length, "{n} languages", "{n} languages")
      : texts[0]?.label,
    ...(exact && exact.subtitle_tracks.length
      ? {
        id: "bar-subtitles",
        items: [
          { id: same, label: t("As in Settings"), checked: !own },
          { id: "-1", label: t("Off"), checked: own && !text },
          ...rows("subtitles", exact.subtitle_tracks, own),
        ],
        choose: (id: string) => keep({ subtitle_track: id === same ? null : Number(id) }),
      }
      : file.subtitles.length
      ? {
        id: "bar-subtitles",
        items: [
          { id: same, label: t("As in Settings"), checked: !wanted },
          { id: "off", label: t("Off"), checked: wanted === "off" },
          ...(forced
            ? [{ id: "forced", label: t("Signs only"), checked: wanted === "forced" }]
            : []),
          ...texts.map((entry) => ({ ...entry, checked: entry.id === wanted })),
        ],
        choose: (id: string) =>
          save(
            id === same
              ? { subtitles: null, subtitles_foreign_only: null }
              // A chosen language also shows when the sound has the same one.
              : { subtitles: id, subtitles_foreign_only: false },
          ),
      }
      : {}),
  });
  return cells;
}

/** The version that a detail page plays, kept on the page so that Back finds it again. */
export function useVersion(
  files: () => MediaFile[] | undefined,
  versions: () => ServerItem["video_versions"] | undefined,
) {
  const page = untracked(current);
  const usual = untracked(preferredEdition);
  const picked = signal(page.edition);
  const file = () => {
    const all = files();
    return all?.find((f) => f.id === picked()) ??
      (usual ? all?.find((f) => f.edition === usual) : undefined) ??
      all?.find((f) => f.available !== false) ?? all?.[0];
  };
  const choose = (id?: string) => {
    page.edition = id;
    picked.set(id);
  };
  const cell = (): Pick<PlayCell, "id" | "items" | "choose"> | undefined => {
    const all = versions();
    if (!all || all.length < 2) return undefined;
    const now = picked();
    return {
      id: "video-versions",
      items: [
        { id: "auto", label: t("Automatic"), checked: !all.some((v) => v.file_id === now) },
        ...all.map((v) => ({ id: v.file_id, label: v.label, checked: v.file_id === now })),
      ],
      choose: (id) => choose(id === "auto" ? undefined : id),
    };
  };
  /** The version chosen on the page; the server picks without one. */
  const chosen = () => versions()?.some((v) => v.file_id === picked()) ? picked() : undefined;
  return { file, choose, cell, chosen };
}

export function PlayBar(p: { cells: PlayCell[] }) {
  return <MediaFacts id="play-bar" cells={p.cells} />;
}
