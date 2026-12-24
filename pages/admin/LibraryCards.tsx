// The parts of Administration › Libraries: totals over all libraries, one
// card per library, and the window that edits one.
import { computed, Scroll, signal, Text, View } from "nsh";
import { MenuButton } from "nsh/base";
import type { AdminLibrary, LibraryNumbers, StorageReport } from "../../api/admin";
import { type Kind, kinds } from "../../api/types";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Icon, KindIcon, type SymbolName } from "../../components/Icon";
import { KindArt } from "../../components/KindArt";
import { Modal } from "../../components/Modal";
import type { Art } from "../../model";
import { center, fill, ink, radius, ring, row, tint, type } from "../../theme";
import { Split } from "./charts";
import { bytes, count, named, plural, scanState, stage, type Tone, when } from "./format";
import { SettingsTab } from "./LibraryDetail";
import { Badge, Meter, outcome } from "./parts";
import { ScanTracker } from "./ScanTracker";

export const kindIcons: Record<Kind, SymbolName> = {
  movies: "movie",
  tv: "tv",
  anime: "anime",
  music: "music",
  books: "book",
  audiobooks: "headphones",
};
type Size = StorageReport["libraries"][number];

/** What people count, by the server's names, in the order that the page says it. */
const counted: [key: string, one: string, many: string][] = [
  ["movie", "movie", "movies"],
  ["series", "show", "shows"],
  ["episode", "episode", "episodes"],
  ["track", "song", "songs"],
  ["album", "album", "albums"],
  ["book", "book", "books"],
  ["audiobook", "audiobook", "audiobooks"],
];
/** "312 shows, 14,870 episodes" */
export const titlesText = (items: Record<string, number>) =>
  counted.filter(([key]) => items[key]).map(([key, one, many]) => plural(items[key], one, many))
    .join(", ") || "No titles yet";

/** Libraries of one kind stay together, in the order of the main sections. */
export const byKind = (a: AdminLibrary, b: AdminLibrary) =>
  kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || a.name.localeCompare(b.name);

const scanning = (l: AdminLibrary) => !!l.last_scan && !l.last_scan.finished_at;
export const offline = (l: AdminLibrary) =>
  l.last_scan?.outcome === "failed" && l.last_scan.summary === "root_offline";

const unusable = (files: number) =>
  plural(files, "file is", "files are") + " missing or cannot be read";

/** "Music and Films are being scanned. 3 libraries need a look." */
export function summary(libraries: AdminLibrary[], problems = 0): string {
  const active = libraries.filter((l) => scanning(l) && !l.last_scan!.waiting);
  const look = libraries.filter((l) => {
    const scan = l.last_scan;
    return !scan || scan.outcome === "failed";
  });
  const files = problems ? unusable(problems) + "." : "";
  const [first, second] = active;
  const scans = !first
    ? ""
    : active.length === 1
    ? first.name + " is being scanned."
    : active.length === 2
    ? first.name + " and " + second.name + " are being scanned."
    : count(active.length) + " libraries are being scanned.";
  const looks = !look.length
    ? ""
    : look.length === 1
    ? look[0].name + " needs a look."
    : count(look.length) + " libraries need a look.";
  return [scans, looks, files].filter(Boolean).join(" ") || "Every library is up to date.";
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
    counted.map(([key, one, many]) => {
      const all = (p.numbers ?? []).reduce((n, l) => n + (l.items[key] ?? 0), 0);
      return { all, value: count(all), label: all === 1 ? one : many };
    }).filter((t) => t.all);
  const figures = () => [
    ...(titles().length ? titles() : [{ value: count(files()), label: "files" }]),
    { value: bytes(media()), label: "of media" },
    ...(disks().length ? [{ value: bytes(free()), label: "free" }] : []),
  ];
  return (
    <View
      testID="library-totals"
      style={{
        gap: 16,
        padding: 18,
        borderRadius: radius.card,
        backgroundColor: ink.surface,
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
            label="Space by kind"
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
    if (offline(l())) return ["Folder offline", "poor"];
    if (!scan) return ["Not scanned yet", "quiet"];
    if (scan.waiting) return ["Scan waits to go on", "quiet"];
    return scan.outcome === "completed" ? undefined : stage(scanState(scan));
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
    if (at) return "Scanning, " + count(at.done) + " of " + count(at.total) + " folders";
    const text = l().scanned_at ? "Scanned " + when(l().scanned_at) : "No complete scan yet";
    return text + (l().watch ? ", watches its folders" : "");
  };
  const problems = () => p.problems ?? 0;
  return (
    <View
      testID={"library-" + l().id}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      style={{
        width: p.width ?? "100%",
        borderRadius: radius.card,
        backgroundColor: ink.surface,
        borderWidth: 1,
        borderColor: ink.rule,
        overflow: "hidden",
      }}
    >
      <Tap
        id={"open-library-" + l().id}
        label={"Open " + l().name + " details"}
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
            <View style={{ borderRadius: 10, backgroundColor: "#08080bb3" }}>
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
              ? plural(p.size.files, "file")
              : named(l().kind)}
          </Text>
          {p.size ? <Text style={type.time}>{bytes(p.size.bytes)}</Text> : null}
        </View>
        {p.size
          ? (
            <View
              accessible
              accessibilityLabel={Math.round(share() * 100) + "% of all media"}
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
          ? <Meter fraction={folders()!.done / folders()!.total} label={l().name + " scan"} />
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
              label={unusable(problems()) + ". Show problems"}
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
            label="Scan"
            about={l().name}
            disabled={p.busy || active()}
            press={p.scan}
          />
          <Button
            small
            quiet
            id={"edit-library-" + l().id}
            label="Edit"
            about={l().name}
            press={p.edit}
          />
          <View style={{ flex: 1 }} />
          <MenuButton
            testID={"more-library-" + l().id}
            accessibilityLabel={"More for " + l().name}
            items={[
              { id: "overview", label: "Details and upkeep" },
              { id: "issues", label: "Problems with files" },
              { id: "history", label: "Scan history" },
              { id: "settings", label: "Scan options" },
            ]}
            onSelect={(e) => p.open(e.id)}
            style={[center, { width: 36, height: 36, borderRadius: radius.button }]}
            hoverStyle={{ backgroundColor: ink.raised }}
            focusVisibleStyle={ring()}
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
      label={"Edit " + p.library().name}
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
              {plural(p.size.files, "file") + ", " + bytes(p.size.bytes) + "."}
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
