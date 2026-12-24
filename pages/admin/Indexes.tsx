// Administration › Diagnostics › Database indexes: the largest ones, and a
// rebuild of one at a time.
import { Text, View } from "nsh";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { changes } from "./Engine";
import { Badge, Freshness, outcome, Part, Pending, Table } from "./parts";
import { bytes, when } from "./format";

const working = ["available", "pending", "scheduled", "retryable", "running"];
const SHOWN = 12;

export function Indexes() {
  const say = outcome();
  const state = live(admin.indexes, (): number => rebuilding() ? 2000 : 60_000);
  const change = changes(say, () => state.refresh());
  const rebuilding = () => {
    const last = state.data()?.reindex;
    return last && working.includes(last.state) ? last.index : undefined;
  };
  // A broken index shows even when it is small.
  const rows = () => state.data()!.indexes.filter((index, n) => n < SHOWN || !index.valid);
  const last = () => {
    const job = state.data()?.reindex;
    if (!job) return "";
    if (job.state === "running") return " Rebuilding " + job.index + ".";
    if (working.includes(job.state)) return " " + job.index + " waits for a free worker.";
    return (job.state === "completed" ? " Last rebuilt: " : " The last rebuild stopped early: ") +
      job.index + ", " + when(job.finished_at ?? job.queued_at) + ".";
  };
  return (
    <Part id="database-indexes" title="Database indexes">
      {say.view("indexes-outcome")}
      <Pending live={state} id="database-indexes" what="the indexes" />
      <Freshness live={state} id="database-indexes" />
      {state.data()
        ? (
          <View style={{ gap: 14 }}>
            <Table
              id="index-table"
              rows={rows()}
              keyOf={(index) => index.name}
              empty="PostgreSQL reports no indexes."
              actionsWidth={112}
              columns={[
                {
                  label: "Index",
                  flex: 2.2,
                  cell: (index) => (
                    <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                      <Text style={[type.label, { fontSize: 13 }]}>{index.name}</Text>
                      {index.valid ? null : <Badge label="Needs a rebuild" tone="fair" />}
                    </View>
                  ),
                },
                { label: "Table", flex: 1.4, text: (index) => index.table },
                { label: "Size", figure: true, text: (index) => bytes(index.bytes) },
              ]}
              actions={(index) => (
                <Button
                  small
                  id={"reindex-" + index.name}
                  label={rebuilding() === index.name ? "Rebuilding…" : "Rebuild"}
                  disabled={!!rebuilding() || !!change.busy()}
                  press={() =>
                    void change.run("reindex", async () => {
                      await admin.rebuildIndex(index.name);
                      return "The rebuild is queued. You can keep using Heya while it runs.";
                    })}
                />
              )}
            />
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              {"The " + SHOWN +
                " largest indexes. A rebuild makes an index smaller after many changes." +
                last()}
            </Text>
          </View>
        )
        : null}
    </Part>
  );
}
