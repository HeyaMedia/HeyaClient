// Administration › Diagnostics, its first tab: how the server is doing at a glance.
// Every box leads to the tab that has the details.
import { computed, Text, View } from "nsh";
import { plural, said, t, tx } from "../../i18n";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { Button } from "../../components/Controls";
import type { Cell } from "../../components/Details";
import { SettingsTiles } from "./parts";
import { openSection } from "../../store";
import { ink, row, type } from "../../theme";
import { Columns, Split } from "./charts";
import { bytes, count, span } from "./format";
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
      label={t("Open {area}", { area: said(p.area) })}
      press={() => openSection("Settings", p.area)}
    />
  );
}

function Disks() {
  const report = live(admin.storage, onNews);
  const used = (d: admin.StorageReport["disks"][number]) =>
    d.total_bytes ? (d.total_bytes - d.available_bytes) / d.total_bytes * 100 : 0;
  const media = () => (report.data()?.libraries ?? []).reduce((n, l) => n + l.bytes, 0);
  return (
    <Part id="glance-storage" title={t("Storage")} extra={<Open area="Storage" />}>
      <Pending live={report} id="glance-storage" what={t("disk use")} />
      <Freshness live={report} id="glance-storage" />
      <If when={report.data()}>
        {(r) => (
          <View style={{ gap: 16 }}>
            <Each of={r().disks} key={(d) => d.mount}>
              {(d) => (
                <View
                  accessible
                  accessibilityLabel={lowDisk(d())
                    ? t("{mount}: {available} free of {total}, almost full", {
                      mount: d().mount,
                      available: bytes(d().available_bytes),
                      total: bytes(d().total_bytes),
                    })
                    : t("{mount}: {available} free of {total}", {
                      mount: d().mount,
                      available: bytes(d().available_bytes),
                      total: bytes(d().total_bytes),
                    })}
                  style={{ gap: 6 }}
                >
                  <View style={[row, { gap: 10 }]}>
                    <Text style={[type.label, { flex: 1, fontSize: 13, numberOfLines: 1 }]}>
                      {d().mount}
                    </Text>
                    <Text style={[type.meta, { color: lowDisk(d()) ? ink.poor : ink.secondary }]}>
                      {t("{available} free of {total}", {
                        available: bytes(d().available_bytes),
                        total: bytes(d().total_bytes),
                      })}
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
                  label={t("Library sizes")}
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
  const summary = live(() => admin.logSummary({ level: "warn" }), onNews);
  const columns = computed(() => summary.data() ? logColumns(summary.data()!, false) : []);
  const total = (i: number) => columns().reduce((n, c) => n + (c.values?.[i] ?? 0), 0);
  return (
    <Part id="glance-log" title={t("Warnings and errors")} extra={<Open area="Logs" />}>
      <Pending live={summary} id="glance-log" what={t("the log")} />
      <Freshness live={summary} id="glance-log" />
      {summary.data()
        ? columns().length
          ? (
            <>
              <Text style={type.meta}>
                {plural(
                  total(1),
                  "{n} warning and {total} in the log.",
                  "{n} warnings and {total} in the log.",
                  { total: plural(total(2), "{n} error", "{n} errors") },
                )}
              </Text>
              <Columns
                id="glance-log-columns"
                title={t("Warnings and errors over time")}
                series={[
                  { name: t("Warnings"), color: ink.fair },
                  { name: t("Errors"), color: ink.poor },
                ]}
                columns={columns().map((c) => ({ at: c.at, values: c.values?.slice(1) }))}
                step={summary.data()!.step_seconds * 1000}
                press={() => openSection("Settings", "Logs")}
              />
            </>
          )
          : <Text style={type.meta}>{t("The log has no warnings or errors.")}</Text>
        : null}
    </Part>
  );
}

export function GlancePanel() {
  const report = live(admin.diagnostics, onNews);
  const overview = live(admin.overview, onNews);
  const system = live(admin.system, onNews);
  const health = healthOf(report);
  const troubled = () => health().filter((c) => c.tone).length;
  const waiting = () => (overview.data()?.queues ?? []).reduce((n, q) => n + q.waiting, 0);
  const failed = () => overview.data()?.traffic.server_errors ?? 0;
  const cells = (): Cell[] => [
    {
      label: tx("the state of the server", "Health"),
      value: !health().length
        ? "—"
        : troubled()
        ? t("{troubled} to look at", { troubled: troubled() })
        : t("All good"),
      color: !health().length
        ? undefined
        : health().some((c) => c.tone === "poor")
        ? ink.poor
        : troubled()
        ? ink.fair
        : ink.good,
    },
    {
      label: t("Running for"),
      value: system.data() ? span(system.data()!.server_uptime_seconds) : "—",
    },
    { label: t("Jobs waiting"), value: overview.data() ? count(waiting()) : "—" },
    {
      label: t("Server errors"),
      value: overview.data() ? count(failed()) : "—",
      color: failed() ? ink.poor : undefined,
    },
  ];
  return (
    <View style={{ gap: 26 }}>
      <SettingsTiles cells={cells()} />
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
