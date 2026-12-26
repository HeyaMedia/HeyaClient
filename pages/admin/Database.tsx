// Administration › Diagnostics › Database: size, cache use, the largest tables
// and one background tidy-up (VACUUM ANALYZE).
import { Text, View } from "nsh";
import { number, t } from "../../i18n";
import { ink, row, tint, type TintName, type } from "../../theme";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { Split } from "./charts";
import { changes } from "./changes";
import { Card, Figure, Freshness, outcome, Part, Pending, Table } from "./parts";
import { bytes, count, named, when, working } from "./format";

/** What each group of tables holds, and its color in the bar. */
const groups = (): Record<string, [string, TintName]> => ({
  catalog: [t("Titles and files"), "files"],
  metadata: [t("Details from the web"), "matching"],
  music: [t("Music analysis"), "analysis"],
  jobs: [t("Jobs"), "scans"],
  activity: [t("History and accounts"), "streams"],
  other: [t("Other"), "upkeep"],
});

export function DatabaseUpkeep() {
  const say = outcome();
  const state = live(admin.database, (): number => tidying() ? 2000 : onNews());
  const change = changes(say, () => state.refresh());
  const tidying = () => {
    const last = state.data()?.vacuum?.state;
    return !!last && working.includes(last);
  };
  const last = () => {
    const v = state.data()?.vacuum;
    if (!v) return t("PostgreSQL also tidies up by itself.");
    if (v.state === "running") {
      return t("Tidying since {startedAt}.", { startedAt: when(v.started_at) });
    }
    if (working.includes(v.state)) return t("Waiting for a free worker.");
    return (v.state === "completed"
      ? t("Last tidied {finishedAt}.", { finishedAt: when(v.finished_at ?? v.queued_at) })
      : t("The last tidy-up stopped early, {finishedAt}.", {
        finishedAt: when(v.finished_at ?? v.queued_at),
      }));
  };
  return (
    <Part
      id="database"
      title={t("Database")}
      extra={
        <Button
          small
          id="database-tidy"
          icon="restart"
          label={tidying() ? t("Tidying…") : t("Tidy up")}
          disabled={!state.data() || tidying() || !!change.busy()}
          press={() =>
            void change.run("tidy", async () => {
              await admin.vacuumDatabase();
              return t("The tidy-up is queued. You can keep using Heya while it runs.");
            })}
        />
      }
    >
      {say.view("database-outcome")}
      <Pending live={state} id="database" what={t("the database")} />
      <Freshness live={state} id="database" />
      <If when={state.data()}>
        {(d) => (
          <View style={{ gap: 14 }}>
            <View style={[row, { gap: 12, flexWrap: "wrap", alignItems: "stretch" }]}>
              <Card title={t("Size")}>
                <Figure value={bytes(d().size_bytes)} />
              </Card>
              <Card title={t("Read from memory")}>
                <Figure
                  value={d().cache_hit_rate == null
                    ? "—"
                    : number(d().cache_hit_rate! * 100, 1) + "%"}
                  color={d().cache_hit_rate != null && d().cache_hit_rate! < 0.9
                    ? ink.fair
                    : undefined}
                />
              </Card>
              <Card title={t("Leftover rows")}>
                <Figure value={count(d().tables.reduce((n, item) => n + item.dead_rows, 0))} />
              </Card>
            </View>
            <Split
              label={t("Database size by content")}
              total={d().size_bytes}
              say={bytes}
              slices={d().groups.map((g) => ({
                name: groups()[g.name]?.[0] ?? named(g.name),
                value: g.bytes,
                color: tint(groups()[g.name]?.[1] ?? "upkeep"),
              }))}
            />
            <Table
              id="database-tables"
              rows={d().tables.slice(0, 12)}
              keyOf={(item) => item.name}
              empty={t("PostgreSQL reports no tables.")}
              columns={[
                { label: t("Table"), flex: 1.8, text: (item) => item.name },
                {
                  label: t("Rows"),
                  figure: true,
                  text: (
                    item,
                  ) => (item.rows_estimate == null ? "—" : "≈ " + count(item.rows_estimate)),
                },
                { label: t("Data"), figure: true, text: (item) => bytes(item.table_bytes) },
                { label: t("Indexes"), figure: true, text: (item) => bytes(item.index_bytes) },
                { label: t("Leftover"), figure: true, text: (item) => count(item.dead_rows) },
                { label: t("Tidied"), figure: true, text: (item) => when(item.last_vacuum) },
              ]}
            />
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              {t(
                "Tidying clears the rows that edits leave behind and refreshes the statistics PostgreSQL plans with. {last}",
                { last: last() },
              )}
            </Text>
          </View>
        )}
      </If>
    </Part>
  );
}
