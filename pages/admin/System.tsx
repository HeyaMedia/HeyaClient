// Administration › Diagnostics › System: the computer that the server runs on,
// and what each of its processes uses.
import { Text, View } from "nsh";
import { later, plural, said, t } from "../../i18n";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { row, type } from "../../theme";
import { bytes, count, engine, span } from "./format";
import { ServerFacts } from "./Overview";
import { Card, Figure, Freshness, Pairs, Panel, Pending } from "./parts";
import { Processes } from "./Processes";

const names: Record<string, string> = {
  aarch64: "ARM, 64-bit",
  x86_64: later("Intel or AMD, 64-bit"),
};
const readable = (name?: string) => name ? said(names[name]) ?? name : "—";

export function SystemPanel() {
  const overview = live(admin.overview, () => 30_000);
  const report = live(admin.diagnostics);
  const system = live(admin.system, () => 60_000);
  const s = system.data;
  const lasted = (seconds?: number | null) => seconds == null ? "—" : span(seconds);
  const engines = () => (report.data()?.video_candidates ?? []).filter((e) => e !== "software");
  return (
    <Panel wide>
      <Freshness live={system} id="system" />
      <Pending live={system} id="system" what={t("the system")} />
      <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
        <Card id="system-server" title="Heya" icon="server">
          <Figure value={s()?.version ?? "—"} note={t("version")} />
          <Pairs
            rows={[
              [t("Running for"), lasted(s()?.server_uptime_seconds)],
              [t("Database"), bytes(overview.data()?.database.size_bytes)],
            ]}
          />
        </Card>
        <Card id="system-computer" title={t("Computer")} icon="gauge">
          <Figure value={bytes(s()?.memory_total_bytes)} note={t("memory")} />
          <Pairs
            rows={[
              [t("System"), s()?.os ?? "—"],
              [t("Processor"), s()?.processor ?? readable(s()?.architecture)],
              [
                t("Cores"),
                s()
                  ? (s()!.cores
                    ? plural(s()!.threads, "{cores}, {n} thread", "{cores}, {n} threads", {
                      cores: count(s()!.cores!),
                    })
                    : plural(s()!.threads, "{n} thread", "{n} threads"))
                  : "—",
              ],
              ...(s()?.graphics.length
                ? [[t("Graphics"), s()!.graphics.join(", ")] as [string, string]]
                : []),
              [t("Running for"), lasted(s()?.computer_uptime_seconds)],
            ]}
          />
        </Card>
        <Card id="system-video" title={t("Video conversion")} icon="play">
          <Figure
            value={engines().length ? count(engines().length) : report.data() ? t("None") : "—"}
            note={engines().length === 1 ? t("hardware encoder") : t("hardware encoders")}
          />
          <Text style={[type.meta, { fontSize: 12.5, lineHeight: 18 }]}>
            {engines().length
              ? engines().map(engine).join(", ")
              : report.data()
              ? t("The processor converts video. That takes more power than hardware.")
              : ""}
          </Text>
        </Card>
      </View>
      <Processes />
      <If when={overview.data()}>{(o) => <ServerFacts o={o} />}</If>
    </Panel>
  );
}
