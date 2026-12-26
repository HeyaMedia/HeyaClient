// Administration › Storage: free space on each disk, what the libraries take,
// and what the server keeps for itself.
import { Text, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Icon } from "../../components/Icon";
import * as admin from "../../api/admin";
import type { StorageReport } from "../../api/admin";
import { live } from "../../api/live";
import { type Slice, Split } from "./charts";
import { Badge, Freshness, Panel, Part, Pending, Table } from "./parts";
import { bytes, count, named, when } from "./format";

/** Fixed colors for parts of a whole, in order. Checked for color blindness on the card. */
const parts = ["#9085e9", "#199e70", "#c98500", "#3987e5", "#d55181"];

const folders: Record<string, [string, string]> = {
  artwork: ["Artwork", "Posters, covers and backdrops. Heya downloads them again when needed."],
  video: ["Video cache", "Converted video kept for replay and seeking."],
  models: ["Analysis models", "Models for music analysis."],
  metadata: ["Metadata", "Details of matched titles."],
  backups: ["Backups", "Database backups. Heya does not remove them."],
  "previews-v1": ["Trickplay", "Small pictures shown while you drag along the timeline."],
  "accelerator-v1": ["Conversion timings", "Measured hardware paths."],
  subtitles: ["Subtitles", "Downloaded and extracted subtitles."],
  markers: ["Skip markers", "Audio fingerprints of intros and credits."],
  listen: ["Podcasts", "Podcast feeds."],
  keys: ["Keys", "Encryption keys. Keep these with your backups."],
};
const folderName = (name: string) => folders[name]?.[0] ?? named(name);

export const lowDisk = (d: StorageReport["disks"][number]) =>
  d.total_bytes > 0 &&
  (d.available_bytes < 20e9 || d.available_bytes / d.total_bytes < 0.02);

/** The largest parts by name, and the rest as one. */
export function slices(all: { name: string; value: number }[]): Slice[] {
  const sorted = [...all].sort((a, b) => b.value - a.value);
  const head = sorted.length > parts.length ? sorted.slice(0, parts.length - 1) : sorted;
  const rest = sorted.slice(head.length).reduce((n, x) => n + x.value, 0);
  return [
    ...head.map((x, i) => ({ ...x, color: parts[i] })),
    ...(rest ? [{ name: "Other", value: rest, color: ink.muted }] : []),
  ];
}

export function DiskCard(p: { disk: StorageReport["disks"][number] }) {
  const used = () => p.disk.total_bytes - p.disk.available_bytes;
  const tight = () => p.disk.total_bytes > 0 && p.disk.available_bytes < p.disk.total_bytes / 10;
  return (
    <View
      style={{
        flexGrow: 1,
        flexBasis: 360,
        maxWidth: "100%",
        minWidth: 0,
        gap: 14,
        padding: 18,
        borderRadius: radius.card,
        backgroundColor: ink.surface,
        borderWidth: 1,
        borderColor: lowDisk(p.disk) ? ink.poorWash : ink.rule,
      }}
    >
      <View style={[row, { gap: 9 }]}>
        <Icon name="server" size={16} color={ink.muted} />
        <Text style={[type.title, { flex: 1, numberOfLines: 1 }]}>{p.disk.mount}</Text>
        {lowDisk(p.disk)
          ? <Badge label="Almost full" tone="poor" />
          : tight()
          ? <Badge label="Getting full" tone="fair" />
          : null}
      </View>
      <View style={[row, { gap: 8, alignItems: "flex-end" }]}>
        <Text style={[type.figure, { fontSize: 26 }]}>{bytes(p.disk.available_bytes)}</Text>
        <Text style={[type.meta, { paddingBottom: 4 }]}>
          {"free of " + bytes(p.disk.total_bytes)}
        </Text>
      </View>
      <View
        role="progressbar"
        accessibilityLabel={p.disk.mount + " space used"}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: Math.round(used() / Math.max(1, p.disk.total_bytes) * 100),
        }}
        style={{ height: 10, borderRadius: 5, overflow: "hidden", backgroundColor: ink.track }}
      >
        <View
          style={{
            height: 10,
            borderRadius: 5,
            width: `${used() / Math.max(1, p.disk.total_bytes) * 100}%` as const,
            backgroundColor: lowDisk(p.disk) ? ink.poor : tight() ? ink.fair : ink.primary,
          }}
        />
      </View>
      <Text style={[type.meta, { lineHeight: 18 }]}>
        {[p.disk.data ? "Server data" : "", ...p.disk.libraries].filter(Boolean).join(" · ")}
      </Text>
    </View>
  );
}

export function StoragePanel() {
  const report = live(admin.storage, () => 60_000);
  const media = () => report.data()?.libraries.reduce((n, l) => n + l.bytes, 0) ?? 0;
  const own = () => report.data()?.folders.reduce((n, f) => n + f.bytes, 0) ?? 0;
  return (
    <View style={{ gap: 26 }}>
      {report.data()
        ? (
          <Ledger
            cells={[
              { label: "Media", value: bytes(media()) },
              {
                label: "Files",
                value: count(report.data()!.libraries.reduce((n, l) => n + l.files, 0)),
              },
              { label: "Server data", value: bytes(own()) },
              { label: "Database", value: bytes(report.data()!.database_bytes) },
            ]}
          />
        )
        : null}
      <Panel wide>
        <Pending live={report} id="storage" what="disk use" />
        <Freshness live={report} id="storage" />
        <If when={report.data()}>
          {(r) => (
            <>
              <Part
                id="storage-disks"
                title="Disks"
                note={String(r().disks.length)}
                extra={
                  <Button
                    small
                    id="storage-refresh"
                    icon="restart"
                    label="Refresh"
                    press={() => void report.refresh()}
                  />
                }
              >
                {r().disks.length
                  ? (
                    <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
                      <Each of={r().disks} key={(d) => d.mount}>
                        {(d) => <DiskCard disk={d()} />}
                      </Each>
                    </View>
                  )
                  : <Text style={type.meta}>The server could not read its disks.</Text>}
                <Text style={[type.meta, { fontSize: 12 }]}>
                  Network shares that Heya opens itself do not report their free space.
                </Text>
              </Part>
              <Part id="storage-libraries" title="Libraries" note={bytes(media())}>
                <Split
                  label="Library sizes"
                  total={media()}
                  say={bytes}
                  slices={slices(r().libraries.map((l) => ({ name: l.name, value: l.bytes })))}
                />
                <Table
                  id="storage-library-table"
                  rows={r().libraries}
                  keyOf={(l) => l.id}
                  empty="No library is registered."
                  columns={[
                    { label: "Library", flex: 1.6, text: (l) => l.name },
                    { label: "Kind", text: (l) => named(l.kind) },
                    { label: "Files", figure: true, text: (l) => count(l.files) },
                    {
                      label: "Average file",
                      figure: true,
                      text: (l) => l.files ? bytes(Math.round(l.bytes / l.files)) : "—",
                    },
                    { label: "Size", figure: true, text: (l) => bytes(l.bytes) },
                  ]}
                />
              </Part>
              <Part id="storage-data" title="Server data" note={bytes(own())}>
                <Split
                  label="Server data"
                  total={own()}
                  say={bytes}
                  slices={slices(
                    r().folders.map((f) => ({ name: folderName(f.name), value: f.bytes })),
                  )}
                />
                <Table
                  id="storage-folder-table"
                  rows={r().folders}
                  keyOf={(f) => f.name}
                  empty="The data directory is empty."
                  columns={[
                    {
                      label: "Folder",
                      flex: 2.6,
                      cell: (f) => (
                        <View style={{ gap: 3 }}>
                          <Text style={type.label}>{folderName(f.name)}</Text>
                          {folders[f.name]
                            ? (
                              <Text style={[type.meta, { fontSize: 12 }]}>
                                {folders[f.name][1]}
                              </Text>
                            )
                            : null}
                        </View>
                      ),
                    },
                    { label: "Files", figure: true, text: (f) => count(f.files) },
                    { label: "Size", figure: true, text: (f) => bytes(f.bytes) },
                  ]}
                />
                <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
                  {"In " + r().data_path + ". Measured " + when(r().measured_at) +
                    ", at most every ten minutes. The " + bytes(r().database_bytes) +
                    " database is kept by PostgreSQL."}
                </Text>
              </Part>
            </>
          )}
        </If>
      </Panel>
    </View>
  );
}
