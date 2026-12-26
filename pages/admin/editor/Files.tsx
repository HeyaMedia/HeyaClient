import { computed, type JSX, Scroll, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../../i18n";
import { fromServer } from "../../../i18n/server";
import { describe } from "../../../api/client";
import * as editor from "../../../api/editor";
import { live } from "../../../api/live";
import { channelName, codecName } from "../../../api/play";
import { Button, Tap } from "../../../components/Controls";
import { Facts } from "../../../components/Details";
import { bitrate, languageName, time } from "../../../library";
import { ink, radius, row, type } from "../../../theme";
import { bytes } from "../format";
import { ItemFiles } from "../Matching";
import { Badge, More, Pending } from "../parts";

const hdrNames: Record<string, string> = {
  dolby_vision: "Dolby Vision",
  hdr10_plus: "HDR10+",
  hdr10: "HDR10",
  hlg: "HLG",
};
const join = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join("  ·  ");
const language = (code?: string | null) =>
  code && code !== "und" ? languageName(code) : t("Unknown language");
const family = (kind: string) =>
  ["album", "artist", "track"].includes(kind)
    ? "music"
    : ["season", "episode", "series"].includes(kind)
    ? "tv"
    : kind;

function picture(v: NonNullable<editor.ItemFile["video"]>) {
  return join([
    codecName(v.codec ?? undefined),
    v.width && v.height ? v.width + " × " + v.height : "",
    v.hdr
      ? (hdrNames[v.hdr] ?? v.hdr) + (v.dolby_vision_profile ? " " + v.dolby_vision_profile : "")
      : "SDR",
    v.bit_depth ? t("{n} bit", { n: v.bit_depth }) : "",
    v.frame_rate ? t("{n} fps", { n: Number(v.frame_rate.toFixed(3)) }) : "",
    bitrate(v.bit_rate),
  ]);
}

/** Everything known about one file. A press on its name shows or hides the rest. */
function FileCard(p: { file: editor.ItemFile; open: boolean; parts?: boolean }) {
  const f = () => p.file;
  const open = signal(untracked(() => p.open));
  const sounds = () =>
    f().audio.map((a) =>
      join([
        language(a.language),
        a.atmos ? "Dolby Atmos" : codecName(a.codec ?? undefined),
        channelName(a.channels) || a.channel_layout,
        bitrate(a.bit_rate),
        a.title,
        a.commentary && !/comment/i.test(a.title ?? "") && t("Commentary"),
        a.default && f().audio.length > 1 && t("Default"),
      ])
    );
  const texts = () =>
    f().subtitles.map((s) =>
      join([
        language(s.language),
        codecName(s.codec ?? undefined),
        s.title,
        s.forced && t("Forced"),
        s.hearing_impaired && t("For the hard of hearing"),
        s.source === "sidecar" ? t("Own file") : s.source === "download" ? t("Downloaded") : "",
      ])
    );
  const rows = (): [string, string][] => [
    [t("Folder"), f().folder],
    ...(f().video ? [[t("Video"), picture(f().video!)] as [string, string]] : []),
    [t("Audio"), sounds().join("\n")],
    [t("Subtitles"), texts().join("\n") || (f().video ? t("None") : "")],
    [
      t("Container"),
      join([
        capitals(/\.(\w{2,4})$/.exec(f().name)?.[1] ?? f().container ?? ""),
        bitrate(f().bit_rate),
        f().chapters ? plural(f().chapters, "{n} chapter", "{n} chapters") : "",
      ]),
    ],
    [t("Changed"), f().modified_at.slice(0, 10)],
  ];
  return (
    <View
      style={{
        padding: 14,
        gap: 12,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <Tap
        id={"file-" + f().file_id}
        label={open()
          ? t("Hide the facts of {name}", { name: f().name })
          : t("Show the facts of {name}", { name: f().name })}
        press={() => open.set(!open())}
        style={{ gap: 4 }}
      >
        <Text style={[type.label, { numberOfLines: 3 }]}>{f().name}</Text>
        <Text style={[type.meta, { fontSize: 12.5 }]}>
          {join([
            bytes(f().size_bytes),
            f().duration_ms ? time(f().duration_ms! / 1000) : "",
            f().video?.height ? f().video!.height + "p" : "",
            f().video?.hdr ? hdrNames[f().video!.hdr!] ?? "HDR" : "",
            f().edition,
            !f().video && f().audio[0] && codecName(f().audio[0].codec ?? undefined),
            !f().video && bitrate(f().audio[0]?.bit_rate),
            // Every file is part 1 of something; only a title in several files says so.
            (f().part_number ?? 1) > 1 || p.parts
              ? t("Part {partNumber}", { partNumber: f().part_number ?? 1 })
              : "",
          ])}
        </Text>
      </Tap>
      {f().state !== "ok"
        ? (
          <Badge
            label={fromServer(f().problem) ||
              (f().state === "missing" ? t("Not found on the disk") : t("Error"))}
            tone="poor"
          />
        )
        : null}
      {open() ? <Facts rows={rows().filter((r) => r[1])} /> : null}
    </View>
  );
}

function Group(p: { title: string; note?: string; children: JSX.Element }) {
  return (
    <View style={{ gap: 8 }}>
      <View style={[row, { gap: 10 }]}>
        <Text style={[type.title, { fontSize: 14, flexShrink: 1, numberOfLines: 1 }]}>
          {p.title}
        </Text>
        {p.note ? <Text style={[type.meta, { fontSize: 12 }]}>{p.note}</Text> : null}
      </View>
      {p.children}
    </View>
  );
}

export function Files(p: {
  library: string;
  id: string;
  kind: string;
  /** Opens a season or an episode in the tree. */
  choose: (id: string) => void;
}) {
  const id = untracked(() => p.id);
  const moving = signal(false);
  const rest = signal<editor.TitleFiles[]>([]);
  const failed = signal("");
  const reading = signal(false);
  const data = live(() => editor.titleFiles(id));
  const pages = computed(() => [...(data.data() ? [data.data()!] : []), ...rest()]);
  const seasons = computed(() => pages().flatMap((x) => x.seasons));
  const episodes = computed(() => pages().flatMap((x) => x.episodes));
  const files = computed(() => pages().flatMap((x) => x.files));
  const total = () => data.data()?.total ?? 0;
  /** Whether a title is spread over several files. */
  const inParts = (item: string) =>
    files().some((x) => x.item_id === item && (x.part_number ?? 1) > 1);
  const shown = () => episodes().length || files().length;
  async function more() {
    if (untracked(reading)) return;
    reading.set(true);
    failed.set("");
    try {
      const page = await editor.titleFiles(id, untracked(shown));
      rest.update((all) => [...all, page]);
    } catch (e) {
      failed.set(describe(e));
    } finally {
      reading.set(false);
    }
  }
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {moving()
        ? (
          <View style={{ flex: 1, minHeight: 0 }}>
            <View style={{ paddingHorizontal: 20, paddingTop: 14, alignItems: "flex-start" }}>
              <Button
                small
                quiet
                id="files-back"
                icon="left"
                label={t("Back to the files")}
                press={() => {
                  moving.set(false);
                  rest.set([]);
                  void data.refresh();
                }}
              />
            </View>
            <ItemFiles library={p.library} id={id} kind={family(p.kind)} />
          </View>
        )
        : (
          <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 18 }}>
            <Pending live={data} id="title-files" what={t("the files")} />
            <Each of={seasons()} key={(s) => s.id}>
              {(s) => (
                <Tap
                  id={"files-season-" + s().id}
                  label={t("Show the files of {title}", { title: s().title })}
                  press={() => p.choose(s().id)}
                  hover={{ backgroundColor: ink.hover }}
                  style={[row, {
                    gap: 14,
                    minHeight: 48,
                    paddingHorizontal: 14,
                    borderRadius: radius.card,
                    borderWidth: 1,
                    borderColor: ink.rule,
                  }]}
                >
                  <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>{s().title}</Text>
                  <Text style={type.meta}>
                    {join([
                      plural(
                        s().episodes,
                        "{episodesWithFile} of {n} episode",
                        "{episodesWithFile} of {n} episodes",
                        { episodesWithFile: s().episodes_with_file },
                      ),
                      bytes(s().size_bytes),
                    ])}
                  </Text>
                </Tap>
              )}
            </Each>
            <Each of={episodes()} key={(e) => e.id}>
              {(e) => (
                <Group
                  title={(e().number == null ? "" : e().number + ". ") + e().title}
                  note={e().files.length ? undefined : t("No file")}
                >
                  <Each of={e().files} key={(f) => f.file_id}>
                    {(f) => <FileCard parts={inParts(f().item_id)} file={f()} open={false} />}
                  </Each>
                </Group>
              )}
            </Each>
            <Each of={files()} key={(f) => f.file_id}>
              {(f) => <FileCard parts={inParts(f().item_id)} file={f()} open={total() < 4} />}
            </Each>
            {data.data() && !seasons().length && !shown()
              ? <Text style={type.meta}>{t("There is no file for this item.")}</Text>
              : null}
            {failed() ? <Text style={[type.meta, { color: ink.poor }]}>{failed()}</Text> : null}
            {!seasons().length && total() > shown()
              ? <More id="files-more" more busy={reading()} press={() => void more()} />
              : null}
            {data.data() && total() > 0
              ? (
                <View style={{ alignItems: "flex-start", gap: 6, paddingTop: 4 }}>
                  <Button
                    small
                    id="files-move"
                    label={t("A file belongs somewhere else…")}
                    press={() => moving.set(true)}
                  />
                  <Text style={[type.meta, { fontSize: 12 }]}>
                    {t("Gives a file to another title. Nothing changes on the disk.")}
                  </Text>
                </View>
              )
              : null}
          </Scroll>
        )}
    </View>
  );
}
