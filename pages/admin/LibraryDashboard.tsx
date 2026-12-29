import { computed, Text, View } from "nsh";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { Button } from "../../components/Controls";
import { t } from "../../i18n";
import { openAdminLibrary, openSection } from "../../store";
import { ink, tint, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { Columns } from "./charts";
import { bytes, count } from "./format";
import { jobColumns } from "./History";
import { byKind, unusable } from "./LibraryCards";
import { Attention, type Need } from "./Overview";
import { Card, Freshness, Panel, Pending, Tile } from "./parts";
import { libraryState } from "./ScanTracker";

const day = () => admin.jobHistory("day");
const manage = () => openSection("Settings", "Libraries");

function LibraryHistory() {
  const history = live(day, onNews);
  const columns = computed(() =>
    jobColumns((history.data() ?? []).filter((x) => x.queue === "library"), 24)
  );
  const busy = () => columns().some((c) => c.values.some(Boolean));
  return (
    <Card title={t("Jobs per hour")}>
      <Pending live={history} id="library-hours" what={t("the finished jobs")} />
      <Freshness live={history} id="library-hours" />
      {history.data()
        ? busy()
          ? (
            <Columns
              id="library-hours"
              title={t("Jobs per hour")}
              series={[
                { name: t("Done"), color: tint("previews") },
                { name: t("Failed"), color: ink.poor },
              ]}
              columns={columns()}
              step={3600000}
              height={206}
              press={() => openSection("Settings", "Activity")}
            />
          )
          : <Text style={type.meta}>{t("No finished jobs in the last 24 hours.")}</Text>
        : null}
    </Card>
  );
}

export function LibraryDashboard() {
  const libraries = live(admin.libraries, onNews);
  const cards = live(admin.libraryCards, onNews);
  const list = computed(() => [...(libraries.data() ?? [])].sort(byKind));
  const running = computed(() => list().filter((l) => l.last_scan && !l.last_scan.finished_at));
  const byId = computed(() => new Map(cards.data()?.libraries.map((c) => [c.id, c])));
  const total = (key: "bytes" | "files" | "problems") =>
    list().reduce((n, l) => n + (byId().get(l.id)?.[key] ?? 0), 0);
  const ready = () => list().every((l) => byId().has(l.id));
  const needs = computed(() => {
    const rows: Need[] = [];
    for (const l of list()) {
      const problems = byId().get(l.id)?.problems;
      if (!l.last_scan || ["failed", "interrupted"].includes(l.last_scan.outcome ?? "")) {
        rows.push({
          id: "scan-" + l.id,
          text: libraryState(l)[0],
          tone: l.last_scan ? "poor" : "fair",
          page: l.name,
          open: () => openAdminLibrary(l.id),
        });
      }
      if (problems) {
        rows.push({
          id: "issues-" + l.id,
          text: unusable(problems),
          tone: "poor",
          page: l.name,
          open: () => openAdminLibrary(l.id, "issues"),
        });
      }
    }
    return rows;
  });
  return (
    <Panel wide gap={18}>
      <Pending live={libraries} id="library-list" what={t("libraries")} />
      <Freshness live={libraries} id="library-list" />
      {libraries.data() && !list().length
        ? (
          <Group>
            <Row
              name={t("Libraries")}
              description={t(
                "Add a library with a folder on the server or on your network. Heya then looks for your media there.",
              )}
            >
              <Button id="library-setup" label={t("Settings")} press={manage} />
            </Row>
          </Group>
        )
        : null}
      {list().length
        ? (
          <>
            <Pending live={cards} id="library-counts" what={t("libraries")} />
            <Freshness live={cards} id="library-counts" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              <Tile title={t("Libraries")} value={count(list().length)} press={manage} />
              <Tile title={t("Files")} value={ready() ? count(total("files")) : "—"} />
              <Tile title={t("Storage")} value={ready() ? bytes(total("bytes")) : "—"} />
              <Tile
                title={t("File issues")}
                value={ready() ? count(total("problems")) : "—"}
                tone={total("problems") ? "poor" : undefined}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
              <LibraryHistory />
              {ready() || needs().length ? <Attention needs={needs} /> : null}
            </View>
            {running().length
              ? (
                <Group title={t("Right now")}>
                  <Each of={running()} key={(l) => l.id}>
                    {(l) => (
                      <Row name={l().name} description={libraryState(l())[0]}>
                        <Button
                          small
                          id={"watch-scan-" + l().id}
                          label={t("Open")}
                          press={() => openAdminLibrary(l().id)}
                        />
                      </Row>
                    )}
                  </Each>
                </Group>
              )
              : null}
          </>
        )
        : null}
    </Panel>
  );
}
