// Administration › Diagnostics › Database: the size and upkeep of the database,
// its slowest queries and its indexes.
import { computed, signal, Text, View } from "nsh";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import type { SupportReport } from "../../api/types";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { Ranking } from "./charts";
import { DatabaseUpkeep } from "./Database";
import { bytes, count, elapsed, plural, when } from "./format";
import { Indexes } from "./Indexes";
import { Choices, confirmation, Notice, Panel, Part, Pending, Table } from "./parts";

type Database = NonNullable<SupportReport["database"]>;

function Queries(p: { database: Database; refresh: () => unknown }) {
  const metric = signal("max");
  const table = signal(false);
  const confirm = confirmation();
  const reset = () =>
    confirm.ask({
      title: "Reset query statistics?",
      text:
        "The call counts and times of the media server's queries start again at zero. Your library does not change.",
      action: "Reset statistics",
      run: async () => {
        await admin.resetStatements();
        await p.refresh();
      },
    });
  const rows = () => metric() === "total" ? p.database.most_time : p.database.slowest;
  return (
    <Part
      id="database-queries"
      title="Database queries"
      extra={
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          {p.database.tracking === "active"
            ? <Button small id="queries-reset" label="Reset statistics" press={reset} />
            : null}
          <Choices
            id="query-ranking"
            value={metric()}
            choose={(value) => metric.set(value)}
            items={[{ id: "max", label: "Longest call" }, { id: "total", label: "Total time" }]}
          />
        </View>
      }
    >
      {confirm.view()}
      {p.database.tracking === "active"
        ? (
          <>
            <Text style={type.meta}>
              {"Top 10 for this database and server role" +
                (p.database.reset_at ? " · Stats reset " + when(p.database.reset_at) : "")}
            </Text>
            {table() || !rows().length
              ? (
                <Table
                  id="query-table"
                  rows={rows()}
                  keyOf={(q) => q.query_id}
                  empty="No queries recorded yet. Refresh after using the library."
                  columns={[
                    {
                      label: "Query / ID",
                      flex: 2.4,
                      cell: (q) => (
                        <View style={{ gap: 4 }}>
                          <Text style={[type.label, { fontSize: 13 }]}>{q.label}</Text>
                          <Text style={[type.mono, { fontSize: 10 }]}>{q.query_id}</Text>
                        </View>
                      ),
                    },
                    { label: "Calls", figure: true, text: (q) => count(q.calls) },
                    { label: "Rows", figure: true, text: (q) => count(q.rows) },
                    { label: "Average", figure: true, text: (q) => elapsed(q.mean_ms) },
                    { label: "Longest", figure: true, text: (q) => elapsed(q.max_ms) },
                    { label: "Total", figure: true, text: (q) => elapsed(q.total_ms) },
                    {
                      label: "Temp writes",
                      figure: true,
                      text: (q) => bytes(q.temp_bytes_written),
                    },
                  ]}
                />
              )
              : (
                <Ranking
                  id="query-bars"
                  say={elapsed}
                  rows={rows().map((q) => ({
                    key: q.query_id,
                    name: q.label,
                    value: metric() === "total" ? q.total_ms : q.max_ms,
                    note: plural(q.calls, "call"),
                  }))}
                />
              )}
            {rows().length
              ? (
                <View style={row}>
                  <Button
                    small
                    id="query-details"
                    label={table() ? "Hide details" : "Details"}
                    press={() => table.update((on) => !on)}
                  />
                </View>
              )
              : null}
            <Text style={[type.meta, { fontSize: 12 }]}>
              PostgreSQL measures execution time. Network transfer and client processing can add
              time. Use the query ID to find the statement in pg_stat_statements.
            </Text>
          </>
        )
        : (
          <Notice
            text={p.database.tracking === "unavailable"
              ? "Install pg_stat_statements in the media server database to see timings."
              : p.database.tracking === "disabled"
              ? "Enable pg_stat_statements in PostgreSQL and restart the database to collect timings."
              : "The server could not read query statistics. Check the database role and extension."}
          />
        )}
    </Part>
  );
}

export function DatabasePanel() {
  const report = live(admin.diagnostics);
  const measured = computed(() => !!report.data()?.database);
  return (
    <Panel wide>
      <DatabaseUpkeep />
      <Pending live={report} id="database-queries" what="the slowest queries" />
      {measured()
        ? <Queries database={report.data()!.database!} refresh={() => report.refresh()} />
        : report.data()
        ? <Notice text="The server could not read its database statistics." />
        : null}
      <Indexes />
    </Panel>
  );
}
