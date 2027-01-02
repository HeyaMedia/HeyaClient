// The parts of Administration › Libraries: totals over all libraries, one
// card per library, and the window that edits one.
import { computed, Scroll, signal, Text, View } from "nsh";
import { ended, listed, plural, sentences, t } from "../../i18n";

import type { AdminLibrary, LibraryNumbers, StorageReport } from "../../api/admin";
import { type Kind, kinds } from "../../api/types";
import { ArtView, Button, Tap } from "../../components/Controls";
import { MenuButton } from "../../components/Menu";
import { Icon, KindIcon, type SymbolName } from "../../components/Icon";
import { KindArt } from "../../components/KindArt";
import { Modal } from "../../components/Modal";
import type { Art } from "../../model";
import { center, curve, eases, fill, ink, rounding, row, slab, tint, type } from "../../theme";
import { Split } from "./charts";
import { bytes, count, named, type Tone, when } from "./format";
import { SettingsTab } from "./LibraryDetail";
import { Badge, Meter, outcome } from "./parts";
import { libraryState, ScanTracker } from "./ScanTracker";

export const kindIcons: Record<Kind, SymbolName> = {
  movies: "movie",
  tv: "tv",
  anime: "anime",
  music: "music",
  music_videos: "musicVideo",
  books: "book",
  audiobooks: "headphones",
};
type Size = StorageReport["libraries"][number];

/** What people count, by the server's names, in the order that the page says it. */
const counted: [key: string, name: (n: number) => string, amount: (n: number) => string][] = [
  ["movie", (n) => plural(n, "movie", "movies"), (n) => plural(n, "{n} movie", "{n} movies")],
  ["series", (n) => plural(n, "show", "shows"), (n) => plural(n, "{n} show", "{n} shows")],
  [
    "episode",
    (n) => plural(n, "episode", "episodes"),
    (n) => plural(n, "{n} episode", "{n} episodes"),
  ],
  ["track", (n) => plural(n, "song", "songs"), (n) => plural(n, "{n} song", "{n} songs")],
  ["album", (n) => plural(n, "album", "albums"), (n) => plural(n, "{n} album", "{n} albums")],
  [
    "music_video",
    (n) => plural(n, "music video", "music videos"),
    (n) => plural(n, "{n} music video", "{n} music videos"),
  ],
  ["book", (n) => plural(n, "book", "books"), (n) => plural(n, "{n} book", "{n} books")],
  [
    "audiobook",
    (n) => plural(n, "audiobook", "audiobooks"),
    (n) => plural(n, "{n} audiobook", "{n} audiobooks"),
  ],
];
/** "312 shows, 14,870 episodes" */
const titlesText = (items: Record<string, number>) =>
  listed(...counted.filter(([key]) => items[key]).map(([key, , amount]) => amount(items[key]))) ||
  t("No titles yet");

/** Libraries of one kind stay together, in the order of the main sections. */
export const byKind = (a: AdminLibrary, b: AdminLibrary) =>
  kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name);

const scanning = (l: AdminLibrary) => !!l.last_scan && !l.last_scan.finished_at;
export const offline = (l: AdminLibrary) =>
  l.last_scan?.outcome === "failed" && l.last_scan.summary === "root_offline";

export const unusable = (files: number) =>
  plural(files, "{n} file is missing or cannot be read", "{n} files are missing or cannot be read");

/** "Music and Films are being scanned. 3 libraries need a look." */
export function summary(libraries: AdminLibrary[], problems = 0): string {
  const active = libraries.filter((l) => scanning(l) && !l.last_scan!.waiting);
  const look = libraries.filter((l) => {
    const scan = l.last_scan;
    return !scan || scan.outcome === "failed";
  });
  const files = problems ? ended(unusable(problems)) : "";
  const [first, second] = active;
  const scans = !first
    ? ""
    : active.length === 1
    ? t("{name} is being scanned.", { name: first.name })
    : active.length === 2
    ? t("{name} and {name2} are being scanned.", { name: first.name, name2: second.name })
    : plural(active.length, "{n} libraries are being scanned.", "{n} libraries are being scanned.");
  const looks = !look.length
    ? ""
    : look.length === 1
    ? t("{name} needs a look.", { name: look[0].name })
    : plural(look.length, "{n} libraries need a look.", "{n} libraries need a look.");
  return sentences(scans, looks, files) || t("Every library is up to date.");
}

/** Everything together: how much of each kind, and the space that is left. */
export function LibraryTotals(p: {
  libraries: AdminLibrary[];
  storage?: StorageReport;
  numbers?: LibraryNumbers[];
}) {
  const sizes = () => p.storage?.libraries ?? [];
  const media = () => sizes().reduce((n, s) => n + s.bytes, 0);
  const files = () => sizes().reduce((n, s) => n + s.files, 0);
  // A disk with several libraries counts once.
  const disks = () => (p.storage?.disks ?? []).filter((d) => d.libraries.length);
  const free = () => disks().reduce((n, d) => n + d.available_bytes, 0);
  const slices = () =>
    kinds.map((kind) => ({
      name: named(kind),
      value: sizes().filter((s) => s.kind === kind).reduce((n, s) => n + s.bytes, 0),
      color: tint(kind),
    }));
  const titles = () =>
    counted.map(([key, name]) => {
      const all = (p.numbers ?? []).reduce((n, l) => n + (l.items[key] ?? 0), 0);
      return { all, value: count(all), label: name(all) };
    }).filter((item) => item.all);
  const figures = () => [
    ...(titles().length ? titles() : [{ value: count(files()), label: t("files") }]),
    { value: bytes(media()), label: t("of media") },
    ...(disks().length ? [{ value: bytes(free()), label: t("free") }] : []),
  ];
  return (
    <View
      testID="library-totals"
      style={{
        gap: 16,
        padding: 18,
        ...rounding.card,
        backgroundColor: ink.surface,
        ...slab(),
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={[row, { gap: 30, rowGap: 12, flexWrap: "wrap" }]}>
        <Each of={figures()} key={(f) => f.label}>
          {(f) => (
            <View style={{ gap: 2 }}>
              <Text style={[type.figure, { fontSize: 24 }]}>{f().value}</Text>
              <Text style={type.meta}>{f().label}</Text>
            </View>
          )}
        </Each>
      </View>
      {media()
        ? (
          <Split
            label={t("Space by kind")}
            slices={slices()}
            total={media() + free()}
            say={bytes}
          />
        )
        : null}
    </View>
  );
}

export function LibraryCard(p: {
  library: () => AdminLibrary;
  width?: number;
  size?: Size;
  /** How many titles of each kind it has. */
  items?: Record<string, number>;
  /** Files that are missing or cannot be read. */
  problems?: number;
  /** All media together, for the bar. */
  total: number;
  picture?: Art;
  busy: boolean;
  job?: number;
  open: (tab?: string) => void;
  scan: () => void;
  edit: () => void;
  dismiss: () => void;
  refresh: () => void;
}) {
  const l = p.library;
  const over = signal(false);
  const active = computed(() => scanning(l()));
  const state = computed<[string, Tone] | undefined>(() => {
    const scan = l().last_scan;
    // A complete scan needs no word on the card.
    return scan?.outcome === "completed" && !scan.waiting ? undefined : libraryState(l());
  });
  const folders = () => {
    const scan = l().last_scan;
    return active() && scan?.folders_total
      ? { done: scan.folders_done ?? 0, total: scan.folders_total }
      : undefined;
  };
  const share = () => (p.size?.bytes ?? 0) / Math.max(1, p.total);
  const note = () => {
    const at = folders();
    if (at) {
      return plural(
        at.total,
        "Scanning, {done} of {n} folders",
        "Scanning, {done} of {n} folders",
        { done: count(at.done) },
      );
    }
    const text = l().scanned_at
      ? t("Scanned {scannedAt}", { scannedAt: when(l().scanned_at) })
      : t("No complete scan yet");
    return text + (l().watch ? t(", watches its folders") : "");
  };
  const problems = () => p.problems ?? 0;
  return (
    <View
      testID={"library-" + l().id}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      style={{
        width: p.width ?? "100%",
        ...rounding.card,
        backgroundColor: ink.surface,
        ...slab(),
        borderWidth: 1,
        borderColor: ink.rule,
        overflow: "hidden",
      }}
    >
      <Tap
        id={"open-library-" + l().id}
        label={t("Open {name} details", { name: l().name })}
        press={() => p.open()}
        style={{ height: 96 }}
      >
        {p.picture && !offline(l())
          ? (
            <ArtView
              src={p.picture}
              position="50% 28%"
              empty={() => <KindArt tint={l().kind} id={l().id} moves={over()} />}
            />
          )
          : <KindArt tint={l().kind} id={l().id} moves={over()} />}
        {/* Dark enough for white text on any picture. */}
        <View
          style={[fill, {
            pointerEvents: "none",
            backgroundImage:
              "linear-gradient(to bottom, #08080b26 0%, #08080b80 45%, #08080be6 100%)",
          }]}
        />
        <View style={[fill, { justifyContent: "flex-end", padding: 12, pointerEvents: "none" }]}>
          <View style={[row, { gap: 10 }]}>
            {/* The icon keeps its color on a picture of the same color. */}
            <View style={{ borderRadius: 10, borderCurve: curve(), backgroundColor: "#08080bb3" }}>
              <KindIcon name={kindIcons[l().kind]} tint={l().kind} />
            </View>
            <Text
              style={[type.section, { flex: 1, fontSize: 19, numberOfLines: 1, color: ink.onArt }]}
            >
              {l().name}
            </Text>
          </View>
        </View>
      </Tap>
      <View style={{ flex: 1, gap: 9, padding: 14 }}>
        <View style={[row, { gap: 10 }]}>
          <Text style={[type.label, { flex: 1 }]}>
            {p.items
              ? titlesText(p.items)
              : p.size
              ? plural(p.size.files, "{n} file", "{n} files")
              : named(l().kind)}
          </Text>
          {p.size ? <Text style={type.time}>{bytes(p.size.bytes)}</Text> : null}
        </View>
        {p.size
          ? (
            <View
              accessible
              accessibilityLabel={t("{share}% of all media", { share: Math.round(share() * 100) })}
              style={{
                height: 6,
                borderRadius: 3,
                overflow: "hidden",
                backgroundColor: ink.track,
              }}
            >
              <View
                style={{
                  height: 6,
                  minWidth: p.size.bytes ? 3 : 0,
                  borderRadius: 3,
                  width: `${share() * 100}%` as const,
                  backgroundColor: tint(l().kind),
                }}
              />
            </View>
          )
          : null}
        <Text style={type.meta}>{note()}</Text>
        {folders()
          ? (
            <Meter
              fraction={folders()!.done / folders()!.total}
              label={t("{name} scan", { name: l().name })}
            />
          )
          : null}
        {state()
          ? (
            <View style={row}>
              <Badge id={"library-state-" + l().id} label={state()![0]} tone={state()![1]} />
            </View>
          )
          : null}
        {problems()
          ? (
            <Tap
              id={"library-failed-" + l().id}
              label={t("{problems}. Show problems", { problems: unusable(problems()) })}
              press={() => p.open("issues")}
              style={{ alignSelf: "flex-start", minHeight: 24, justifyContent: "center" }}
            >
              <Text style={[type.meta, { color: ink.accent }]}>
                {unusable(problems())}
              </Text>
            </Tap>
          )
          : null}
        <Each of={p.job === undefined ? [] : [p.job]} key={String}>
          {(job) => <ScanTracker library={l} job={job()} changed={p.refresh} dismiss={p.dismiss} />}
        </Each>
        <View style={{ flex: 1 }} />
        <View style={[row, { gap: 6 }]}>
          <Button
            small
            id={"scan-" + l().id}
            icon="search"
            label={t("Scan")}
            about={l().name}
            disabled={p.busy || active()}
            press={p.scan}
          />
          <Button
            small
            quiet
            id={"edit-library-" + l().id}
            label={t("Edit")}
            about={l().name}
            press={p.edit}
          />
          <View style={{ flex: 1 }} />
          <MenuButton
            testID={"more-library-" + l().id}
            accessibilityLabel={t("More for {name}", { name: l().name })}
            items={[
              { id: "overview", label: t("Details and upkeep") },
              { id: "issues", label: t("Problems with files") },
              { id: "history", label: t("Scan history") },
              { id: "settings", label: t("Scan options") },
            ]}
            onSelect={(e) => p.open(e.id)}
            style={[eases(), center, { width: 36, height: 36, ...rounding.button }]}
            hoverStyle={{ backgroundColor: ink.raised }}
          >
            <Icon name="more" size={18} color={ink.secondary} />
          </MenuButton>
        </View>
      </View>
    </View>
  );
}

/** The settings of one library over the grid. */
export function EditLibrary(p: {
  library: () => AdminLibrary;
  size?: Size;
  roots: () => string[];
  refresh: () => void;
  removed: (message: string) => void;
  close: () => void;
}) {
  const say = outcome();
  return (
    <Modal
      form
      tall
      label={t("Edit {name}", { name: p.library().name })}
      title={p.library().name}
      closeId="close-library"
      close={p.close}
      width={760}
      actions={<KindIcon name={kindIcons[p.library().kind]} tint={p.library().kind} />}
    >
      <Scroll
        testID="edit-library-scroll"
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{ gap: 16, padding: 20 }}
      >
        {p.size
          ? (
            <Text testID="edit-library-size" style={type.meta}>
              {plural(p.size.files, "{n} file, {bytes}.", "{n} files, {bytes}.", {
                bytes: bytes(p.size.bytes),
              })}
            </Text>
          )
          : null}
        {say.view("edit-library-outcome")}
        <SettingsTab
          tabbed
          library={p.library}
          roots={p.roots}
          say={say}
          refresh={p.refresh}
          removed={p.removed}
        />
      </Scroll>
    </Modal>
  );
}
