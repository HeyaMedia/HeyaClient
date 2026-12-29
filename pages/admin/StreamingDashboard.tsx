import { computed, Text, View } from "nsh";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { t } from "../../i18n";
import { openSection } from "../../store";
import { tint, type } from "../../theme";
import { Trend } from "./charts";
import { bytes, count, stamp } from "./format";
import { Attention, type Need } from "./Overview";
import { Freshness, Panel, Pending, Tile } from "./parts";

const day = () => admin.loadHistory("day");
const conversions = () => openSection("Settings", "Conversions");
const hardware = () => openSection("Settings", "Hardware");

export function StreamingDashboard() {
  const sessions = live(admin.playback, onNews);
  const limits = live(admin.conversions, onNews);
  const history = live(day, onNews);
  const step = () => (history.data()?.step_seconds ?? 60) * 1000;
  const points = (key: "streams" | "conversions") =>
    computed(() => {
      const samples = history.data()?.points;
      if (!samples?.length) return [];
      // End at the very reading shown in the tile. The last saved sample can be older.
      const at = key === "streams" ? sessions.at() : limits.at();
      const value = key === "streams" ? sessions.data()?.length : limits.data()?.active_jobs;
      if (!at || value == null) return [];
      const earlier = samples.flatMap((s) => {
        const time = stamp(s.at);
        return time != null && time < at ? [{ at: time, value: s[key] }] : [];
      });
      return [...earlier, { at, value }];
    });
  const streams = points("streams");
  const jobs = points("conversions");
  const charts = () => (
    <>
      <Pending live={history} id="stream-history" what={t("the load history")} />
      <Freshness live={history} id="stream-history" />
      {history.data() && !history.data()!.points.length
        ? (
          <Text style={type.meta}>
            {t("Nothing is recorded for this time yet. Heya adds one value a minute.")}
          </Text>
        )
        : null}
      {streams().length && jobs().length
        ? (
          <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
            <Trend
              id="stream-history-count"
              title={t("Streams")}
              icon="play"
              color={tint("streams")}
              points={streams()}
              step={step()}
              say={count}
              note={t("at once")}
              basis={260}
            />
            <Trend
              id="stream-history-jobs"
              title={t("Conversions")}
              icon="gauge"
              color={tint("processor")}
              points={jobs()}
              step={step()}
              say={count}
              note={t("at once")}
              basis={260}
            />
          </View>
        )
        : null}
    </>
  );
  const devices = live(admin.hardware, onNews);
  const cache = live(admin.videoCache, onNews);
  const full = () => !!limits.data() && limits.data()!.active_jobs >= limits.data()!.video_jobs;
  const cooling = () => devices.data()?.cooling_down ?? 0;
  const needs = computed(() => {
    const rows: Need[] = [];
    if (cooling()) {
      rows.push({
        id: "hardware",
        text: t("A video conversion failed. Heya will try that method again later."),
        tone: "fair",
        page: t("Hardware"),
        open: hardware,
      });
    }
    if (full()) {
      rows.push({
        id: "capacity",
        text: t("All conversions are busy. New streams may have to wait."),
        tone: "fair",
        page: t("Conversions"),
        open: conversions,
      });
    }
    return rows;
  });
  return (
    <Panel wide gap={18}>
      <Pending live={sessions} id="stream-now" what={t("the streams")} />
      <Freshness live={sessions} id="stream-now" />
      <Pending live={limits} id="stream-limits" what={t("conversion settings")} />
      <Freshness live={limits} id="stream-limits" />
      <Pending live={devices} id="stream-hardware" what={t("hardware")} />
      <Freshness live={devices} id="stream-hardware" />
      <Pending live={cache} id="stream-cache" what={t("the video cache")} />
      <Freshness live={cache} id="stream-cache" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Tile
          title={t("Streams")}
          value={sessions.data() ? count(sessions.data()!.length) : "—"}
          note={t("Right now")}
          press={() => openSection("Settings", "Dashboard")}
        />
        <Tile
          title={t("Converting now")}
          value={limits.data()
            ? t("{running} of {videoJobs}", {
              running: count(limits.data()!.active_jobs),
              videoJobs: count(limits.data()!.video_jobs),
            })
            : "—"}
          tone={full() ? "fair" : undefined}
          press={conversions}
        />
        <Tile
          title={t("Converted video")}
          value={cache.data() ? bytes(cache.data()!.size_bytes) : "—"}
          press={conversions}
        />
        <Tile
          title={t("Space limit")}
          value={cache.data() ? bytes(cache.data()!.limit_bytes) : "—"}
          press={conversions}
        />
      </View>
      {charts()}
      {needs().length || (devices.data() && limits.data())
        ? (
          <View style={{ flexDirection: "row" }}>
            <Attention needs={needs} />
          </View>
        )
        : null}
    </Panel>
  );
}
