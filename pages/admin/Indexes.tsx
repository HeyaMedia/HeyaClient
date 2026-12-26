// Administration › Diagnostics › Database indexes: the largest ones, and a
// rebuild of one at a time.
import { Text, View } from "nsh";
import { sentences, t } from "../../i18n";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { changes } from "./changes";
import { Badge, Freshness, outcome, Part, Pending, Table } from "./parts";
import { bytes, when, working } from "./format";

const SHOWN = 12;

export function Indexes() {
  const say = outcome();
  const state = live(admin.indexes, (): number => rebuilding() ? 2000 : onNews());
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
    if (job.state === "running") return t("Rebuilding {index}.", { index: job.index });
    if (working.includes(job.state)) {
      return t("{index} waits for a free worker.", { index: job.index });
    }
    const values = { index: job.index, time: when(job.finished_at ?? job.queued_at) };
    return job.state === "completed"
      ? t("Last rebuilt: {index}, {time}.", values)
      : t("The last rebuild stopped early: {index}, {time}.", values);
  };
  return (
    <Part id="database-indexes" title={t("Database indexes")}>
      {say.view("indexes-outcome")}
      <Pending live={state} id="database-indexes" what={t("the indexes")} />
      <Freshness live={state} id="database-indexes" />
      {state.data()
        ? (
          <View style={{ gap: 14 }}>
            <Table
              id="index-table"
              rows={rows()}
              keyOf={(index) => index.name}
              empty={t("PostgreSQL reports no indexes.")}
              actionsWidth={112}
              columns={[
                {
                  label: t("Index"),
                  flex: 2.2,
                  cell: (index) => (
                    <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                      <Text style={[type.label, { fontSize: 13 }]}>{index.name}</Text>
                      {index.valid ? null : <Badge label={t("Needs a rebuild")} tone="fair" />}
                    </View>
                  ),
                },
                { label: t("Table"), flex: 1.4, text: (index) => index.table },
                { label: t("Size"), figure: true, text: (index) => bytes(index.bytes) },
              ]}
              actions={(index) => (
                <Button
                  small
                  id={"reindex-" + index.name}
                  label={rebuilding() === index.name ? t("Rebuilding…") : t("Rebuild")}
                  disabled={!!rebuilding() || !!change.busy()}
                  press={() =>
                    void change.run("reindex", async () => {
                      await admin.rebuildIndex(index.name);
                      return t("The rebuild is queued. You can keep using Heya while it runs.");
                    })}
                />
              )}
            />
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              {sentences(
                t(
                  "The {n} largest indexes. A rebuild makes an index smaller after many changes.",
                  { n: SHOWN },
                ),
                last(),
              )}
            </Text>
          </View>
        )
        : null}
    </Part>
  );
}
