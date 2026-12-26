// Administration › Diagnostics, its first tab: how the server is doing at a glance.
// Every box leads to the tab that has the details.
import { computed, Text, View } from "nsh";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { type Cell, Ledger } from "../../components/Details";
import { openSection } from "../../store";
import { ink, row, type } from "../../theme";
import { Columns, Split } from "./charts";
import { bytes, count, plural, span } from "./format";
import { Health, healthOf, SlowRequests } from "./Health";
import { LoadHistory } from "./History";
import { logColumns } from "./Logs";
import { Freshness, Panel, Part, Pending } from "./parts";
import { lowDisk, slices } from "./Storage";

const half = { flexGrow: 1, flexShrink: 1, flexBasis: 440, minWidth: 0, maxWidth: "100%" } as const;

function Open(p: { area: string }) {
  return (
    <Button
      small
      quiet
      id={"glance-" + p.area}
      label={"Open " + p.area}
      press={() => openSection("Settings", p.area)}
    />
  );
}

function Disks() {
  const report = live(admin.storage, () => 60_000);
  const used = (d: admin.StorageReport["disks"][number]) =>
    d.total_bytes ? (d.total_bytes - d.available_bytes) / d.total_bytes * 100 : 0;
  const media = () => (report.data()?.libraries ?? []).reduce((n, l) => n + l.bytes, 0);
  return (
    <Part id="glance-storage" title="Storage" extra={<Open area="Storage" />}>
      <Pending live={report} id="glance-storage" what="disk use" />
      <Freshness live={report} id="glance-storage" />
      <If when={report.data()}>
        {(r) => (
          <View style={{ gap: 16 }}>
            <Each of={r().disks} key={(d) => d.mount}>
              {(d) => (
                <View
                  accessible
                  accessibilityLabel={d().mount + ": " + bytes(d().available_bytes) +
                    " free of " + bytes(d().total_bytes) + (lowDisk(d()) ? ", almost full" : "")}
                  style={{ gap: 6 }}
                >
                  <View style={[row, { gap: 10 }]}>
                    <Text style={[type.label, { flex: 1, fontSize: 13, numberOfLines: 1 }]}>
                      {d().mount}
                    </Text>
                    <Text style={[type.meta, { color: lowDisk(d()) ? ink.poor : ink.secondary }]}>
                      {bytes(d().available_bytes) + " free of " + bytes(d().total_bytes)}
                    </Text>
                  </View>
                  <View
                    style={{
                      height: 8,
                      borderRadius: 4,
                      overflow: "hidden",
                      backgroundColor: ink.track,
                    }}
                  >
                    <View
                      style={{
                        height: 8,
                        width: `${used(d())}%` as const,
                        backgroundColor: lowDisk(d()) ? ink.poor : ink.primary,
                      }}
                    />
                  </View>
                </View>
              )}
            </Each>
            {media()
              ? (
                <Split
                  label="Library sizes"
                  total={media()}
                  say={bytes}
                  slices={slices(r().libraries.map((l) => ({ name: l.name, value: l.bytes })))}
                />
              )
              : null}
          </View>
        )}
      </If>
    </Part>
  );
}

function Troubles() {
  const summary = live(() => admin.logSummary({ level: "warn" }), () => 30_000);
  const columns = computed(() => summary.data() ? logColumns(summary.data()!, false) : []);
  const total = (i: number) => columns().reduce((n, c) => n + (c.values?.[i] ?? 0), 0);
  return (
    <Part id="glance-log" title="Warnings and errors" extra={<Open area="Logs" />}>
      <Pending live={summary} id="glance-log" what="the log" />
      <Freshness live={summary} id="glance-log" />
      {summary.data()
        ? columns().length
          ? (
            <>
              <Text style={type.meta}>
                {plural(total(1), "warning") + " and " + plural(total(2), "error") + " in the log."}
              </Text>
              <Columns
                id="glance-log-columns"
                title="Warnings and errors over time"
                series={[
                  { name: "Warnings", color: ink.fair },
                  { name: "Errors", color: ink.poor },
                ]}
                columns={columns().map((c) => ({ at: c.at, values: c.values?.slice(1) }))}
                step={summary.data()!.step_seconds * 1000}
                press={() => openSection("Settings", "Logs")}
              />
            </>
          )
          : <Text style={type.meta}>The log has no warnings or errors.</Text>
        : null}
    </Part>
  );
}

export function GlancePanel() {
  const report = live(admin.diagnostics, () => 60_000);
  const overview = live(admin.overview, () => 15_000);
  const system = live(admin.system, () => 60_000);
  const health = healthOf(report);
  const troubled = () => health().filter((c) => c.tone).length;
  const waiting = () => (overview.data()?.queues ?? []).reduce((n, q) => n + q.waiting, 0);
  const failed = () => overview.data()?.traffic.server_errors ?? 0;
  const cells = (): Cell[] => [
    {
      label: "Health",
      value: !health().length ? "—" : troubled() ? troubled() + " to look at" : "All good",
      color: !health().length
        ? undefined
        : health().some((c) => c.tone === "poor")
        ? ink.poor
        : troubled()
        ? ink.fair
        : ink.good,
    },
    {
      label: "Running for",
      value: system.data() ? span(system.data()!.server_uptime_seconds) : "—",
    },
    { label: "Jobs waiting", value: overview.data() ? count(waiting()) : "—" },
    {
      label: "Server errors",
      value: overview.data() ? count(failed()) : "—",
      color: failed() ? ink.poor : undefined,
    },
  ];
  return (
    <View style={{ gap: 26 }}>
      <Ledger cells={cells()} />
      <Panel wide>
        <Health report={report} list={health()} />
        <LoadHistory />
        <View style={[row, { flexWrap: "wrap", gap: 32, alignItems: "flex-start" }]}>
          <View style={half}>
            <Disks />
          </View>
          <View style={half}>
            <Troubles />
          </View>
        </View>
        <SlowRequests extra={<Open area="Traffic" />} />
      </Panel>
    </View>
  );
}
