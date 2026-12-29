import { computed, View } from "nsh";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { Button } from "../../components/Controls";
import { plural, t } from "../../i18n";
import { openSection } from "../../store";
import { Group, Row } from "../settings/controls";
import { count } from "./format";
import { QueueHistory } from "./History";
import { Attention, type Need } from "./Overview";
import { Freshness, Panel, Pending, Tile } from "./parts";
import { known } from "./SkipMarkers";

const video = ["markers", "video_preparation"];
const activity = () => openSection("Settings", "Activity");
const times = () => openSection("Settings", "Skip intro/credits");

export function VideoDashboard() {
  const markers = live(admin.markers, onNews);
  const queues = live(admin.queues, onNews);
  const libraries = () => markers.data()?.libraries;
  const videos = computed(() => {
    const total = libraries()?.reduce((n, l) => n + l.videos, 0);
    return total == null
      ? undefined
      : plural([total, count(total)], "of {n} video", "of {n} videos");
  });
  const found = () => libraries()?.reduce((n, l) => n + known(l), 0);
  const work = computed(() => (queues.data() ?? []).filter((q) => video.includes(q.name)));
  const jobs = (key: "running" | "waiting") =>
    queues.data() ? count(work().reduce((n, q) => n + q[key], 0)) : "—";
  const needs = computed(() => {
    const rows: Need[] = [];
    for (const q of work()) {
      if (!q.discarded && !(q.paused && q.waiting)) continue;
      const task = q.name === "markers" ? t("Skip intros and credits") : t("Timeline pictures");
      rows.push({
        id: "video-" + q.name,
        text: q.discarded
          ? plural(q.discarded, "{n} job failed.", "{n} jobs failed.")
          : t("Paused"),
        tone: q.discarded ? "poor" : "fair",
        page: task + " · " + t("Activity"),
        open: activity,
      });
    }
    return rows;
  });
  return (
    <Panel wide gap={18}>
      <Pending live={markers} id="video-times" what={t("your libraries")} />
      <Freshness live={markers} id="video-times" />
      {libraries()?.length === 0
        ? (
          <Group>
            <Row name={t("Films and TV")} description={t("Add a movie or TV library first.")}>
              <Button
                id="video-setup"
                label={t("Libraries")}
                press={() => openSection("Settings", "Libraries")}
              />
            </Row>
          </Group>
        )
        : (
          <>
            <Pending live={queues} id="video-jobs" what={t("background work")} />
            <Freshness live={queues} id="video-jobs" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              <Tile
                id="video-times-found"
                title={t("Intros and credits found")}
                value={count(found())}
                note={videos()}
                press={times}
              />
              <View style={{ flexDirection: "row", flexGrow: 2, flexBasis: 252, gap: 12 }}>
                <Tile title={t("Running")} value={jobs("running")} press={activity} />
                <Tile title={t("Waiting")} value={jobs("waiting")} press={activity} />
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
              <QueueHistory id="video-hours" queues={video} />
              {queues.data() ? <Attention needs={needs} /> : null}
            </View>
          </>
        )}
    </Panel>
  );
}
