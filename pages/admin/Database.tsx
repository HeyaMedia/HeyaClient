// Administration › Diagnostics › Database: size, cache use, the largest tables
// and one background tidy-up (VACUUM ANALYZE).
import { Text, View } from "nsh";
import { ink, row, tint, type TintName, type } from "../../theme";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { Split } from "./charts";
import { changes } from "./Engine";
import { Card, Figure, Freshness, outcome, Part, Pending, Table } from "./parts";
import { bytes, count, named, when } from "./format";

const working = ["available", "pending", "scheduled", "retryable", "running"];

/** What each group of tables holds, and its color in the bar. */
const groups: Record<string, [string, TintName]> = {
  catalog: ["Titles and files", "files"],
  metadata: ["Details from the web", "matching"],
  music: ["Music analysis", "analysis"],
  jobs: ["Jobs", "scans"],
  activity: ["History and accounts", "streams"],
  other: ["Other", "upkeep"],
};

export function DatabaseUpkeep() {
  const say = outcome();
  const state = live(admin.database, (): number => tidying() ? 2000 : 30_000);
  const change = changes(say, () => state.refresh());
  const tidying = () => {
    const last = state.data()?.vacuum?.state;
    return !!last && working.includes(last);
  };
  const last = () => {
    const v = state.data()?.vacuum;
    if (!v) return "PostgreSQL also tidies up by itself.";
    if (v.state === "running") return "Tidying since " + when(v.started_at) + ".";
    if (working.includes(v.state)) return "Waiting for a free worker.";
    return (v.state === "completed" ? "Last tidied " : "The last tidy-up stopped early, ") +
      when(v.finished_at ?? v.queued_at) + ".";
  };
  return (
    <Part
      id="database"
      title="Database"
      extra={
        <Button
          small
          id="database-tidy"
          icon="restart"
          label={tidying() ? "Tidying…" : "Tidy up"}
          disabled={!state.data() || tidying() || !!change.busy()}
          press={() =>
            void change.run("tidy", async () => {
              await admin.vacuumDatabase();
              return "The tidy-up is queued. You can keep using Heya while it runs.";
            })}
        />
      }
    >
      {say.view("database-outcome")}
      <Pending live={state} id="database" what="the database" />
      <Freshness live={state} id="database" />
      <If when={state.data()}>
        {(d) => (
          <View style={{ gap: 14 }}>
            <View style={[row, { gap: 12, flexWrap: "wrap", alignItems: "stretch" }]}>
              <Card title="Size">
                <Figure value={bytes(d().size_bytes)} />
              </Card>
              <Card title="Read from memory">
                <Figure
                  value={d().cache_hit_rate == null
                    ? "—"
                    : (d().cache_hit_rate! * 100).toFixed(1) + "%"}
                  color={d().cache_hit_rate != null && d().cache_hit_rate! < 0.9
                    ? ink.fair
                    : undefined}
                />
              </Card>
              <Card title="Leftover rows">
                <Figure value={count(d().tables.reduce((n, t) => n + t.dead_rows, 0))} />
              </Card>
            </View>
            <Split
              label="Database size by content"
              total={d().size_bytes}
              say={bytes}
              slices={d().groups.map((g) => ({
                name: groups[g.name]?.[0] ?? named(g.name),
                value: g.bytes,
                color: tint(groups[g.name]?.[1] ?? "upkeep"),
              }))}
            />
            <Table
              id="database-tables"
              rows={d().tables.slice(0, 12)}
              keyOf={(t) => t.name}
              empty="PostgreSQL reports no tables."
              columns={[
                { label: "Table", flex: 1.8, text: (t) => t.name },
                {
                  label: "Rows",
                  figure: true,
                  text: (t) => (t.rows_estimate == null ? "—" : "≈ " + count(t.rows_estimate)),
                },
                { label: "Data", figure: true, text: (t) => bytes(t.table_bytes) },
                { label: "Indexes", figure: true, text: (t) => bytes(t.index_bytes) },
                { label: "Leftover", figure: true, text: (t) => count(t.dead_rows) },
                { label: "Tidied", figure: true, text: (t) => when(t.last_vacuum) },
              ]}
            />
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              {"Tidying clears the rows that edits leave behind and refreshes the statistics PostgreSQL plans with. " +
                last()}
            </Text>
          </View>
        )}
      </If>
    </Part>
  );
}
