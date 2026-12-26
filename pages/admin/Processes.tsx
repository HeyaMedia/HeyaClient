// Administration › Diagnostics › System: what each process of the server uses now.
import { Text } from "nsh";
import { capitals, t } from "../../i18n";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import type { Process } from "../../api/types";
import { type } from "../../theme";
import { bytes, count, when } from "./format";
import { Freshness, Part, Pending, Table } from "./parts";

export function Processes() {
  const samples = live(admin.resources, () => 5000);
  const overview = live(admin.overview, onNews);
  const roles = (id: string) => {
    const x = overview.data()?.processes.find((q: Process) => q.id === id);
    return x
      ? [x.http && "HTTP", x.worker && t("Worker"), x.cron && t("Scheduler")].filter(Boolean).join(
        " · ",
      ) || t("No role")
      : t("Process {id}", { id: id.slice(0, 8) });
  };
  return (
    <Part id="resources" title={t("Processes")} note={capitals(t("Latest sample"))}>
      <Pending live={samples} id="resources" what={t("resource samples")} />
      <Freshness live={samples} id="resources" />
      {samples.data()
        ? (
          <Table
            id="resource-table"
            rows={samples.data()!}
            keyOf={(sample) => sample.instance_id}
            empty={t("No online process has reported samples yet.")}
            columns={[
              { label: t("Process"), flex: 1.3, text: (sample) => roles(sample.instance_id) },
              {
                label: t("CPU"),
                flex: 0.6,
                figure: true,
                text: (sample) =>
                  sample.cpu_percent == null ? "—" : count(sample.cpu_percent) + "%",
              },
              {
                label: t("Memory"),
                flex: 0.7,
                figure: true,
                text: (sample) => bytes(sample.resident_bytes),
              },
              {
                label: t("Host available"),
                flex: 1.2,
                text: (sample) =>
                  t("{available} of {total}", {
                    available: bytes(sample.available_bytes),
                    total: bytes(sample.total_bytes),
                  }),
              },
              {
                label: t("Video jobs"),
                flex: 0.7,
                figure: true,
                text: (sample) => count(sample.video_jobs),
              },
              { label: t("Sampled"), text: (sample) => when(sample.sampled_at) },
            ]}
          />
        )
        : null}
      <Text style={[type.meta, { fontSize: 12 }]}>
        {t(
          "100% is one fully used logical processor, so a four-core host can read 400%. FFmpeg runs as its own process and is not in these figures.",
        )}
      </Text>
    </Part>
  );
}
