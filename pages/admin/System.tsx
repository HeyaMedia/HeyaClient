// Administration › System: the computer that the server runs on, how busy it is
// and how full its disks are.
import { Text, View } from "nsh";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { row, type } from "../../theme";
import { bytes, count, engine, plural, span } from "./format";
import { LoadHistory } from "./History";
import { ServerFacts } from "./Overview";
import { Card, Figure, Freshness, Pairs, Panel, Part, Pending } from "./parts";
import { DiskCard } from "./Storage";

const names: Record<string, string> = {
  aarch64: "ARM, 64-bit",
  x86_64: "Intel or AMD, 64-bit",
};
const readable = (name?: string) => name ? names[name] ?? name : "—";

export function SystemPanel() {
  const overview = live(admin.overview, () => 15_000);
  const report = live(admin.diagnostics);
  const system = live(admin.system, () => 60_000);
  const storage = live(admin.storage, () => 60_000);
  const s = system.data;
  const lasted = (seconds?: number | null) => seconds == null ? "—" : span(seconds);
  const engines = () => (report.data()?.video_candidates ?? []).filter((e) => e !== "software");
  return (
    <Panel wide>
      <Freshness live={system} id="system" />
      <Pending live={system} id="system" what="the system" />
      <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
        <Card id="system-server" title="Heya" icon="server">
          <Figure value={s()?.version ?? "—"} note="version" />
          <Pairs
            rows={[
              ["Running for", lasted(s()?.server_uptime_seconds)],
              ["Database", bytes(overview.data()?.database.size_bytes)],
            ]}
          />
        </Card>
        <Card id="system-computer" title="Computer" icon="gauge">
          <Figure value={bytes(s()?.memory_total_bytes)} note="memory" />
          <Pairs
            rows={[
              ["System", s()?.os ?? "—"],
              ["Processor", s()?.processor ?? readable(s()?.architecture)],
              [
                "Cores",
                s()
                  ? (s()!.cores ? count(s()!.cores!) + ", " : "") + plural(s()!.threads, "thread")
                  : "—",
              ],
              ...(s()?.graphics.length
                ? [["Graphics", s()!.graphics.join(", ")] as [string, string]]
                : []),
              ["Running for", lasted(s()?.computer_uptime_seconds)],
            ]}
          />
        </Card>
        <Card id="system-video" title="Video conversion" icon="play">
          <Figure
            value={engines().length ? count(engines().length) : report.data() ? "None" : "—"}
            note={engines().length === 1 ? "hardware encoder" : "hardware encoders"}
          />
          <Text style={[type.meta, { fontSize: 12.5, lineHeight: 18 }]}>
            {engines().length
              ? engines().map(engine).join(", ")
              : report.data()
              ? "The processor converts video. That takes more power than hardware."
              : ""}
          </Text>
        </Card>
      </View>
      <LoadHistory />
      <Part
        id="system-disks"
        title="Disks"
        note={storage.data() ? count(storage.data()!.disks.length) : ""}
      >
        <Pending live={storage} id="system-disks" what="the disks" />
        <Freshness live={storage} id="system-disks" />
        <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
          <Each of={storage.data()?.disks ?? []} key={(d) => d.mount}>
            {(d) => <DiskCard disk={d()} />}
          </Each>
        </View>
        {storage.data() && !storage.data()!.disks.length
          ? <Text style={type.meta}>The server could not read its disks.</Text>
          : null}
      </Part>
      <If when={overview.data()}>{(o) => <ServerFacts o={o} />}</If>
    </Panel>
  );
}
