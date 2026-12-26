// Administration › Diagnostics › System: what each process of the server uses now.
import { Text } from "nsh";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import type { Process } from "../../api/types";
import { type } from "../../theme";
import { bytes, count, when } from "./format";
import { Freshness, Part, Pending, Table } from "./parts";

export function Processes() {
  const samples = live(admin.resources, () => 5000);
  const overview = live(admin.overview, () => 30_000);
  const roles = (id: string) => {
    const x = overview.data()?.processes.find((q: Process) => q.id === id);
    return x
      ? [x.http && "HTTP", x.worker && "Worker", x.cron && "Scheduler"].filter(Boolean).join(
        " · ",
      ) || "No role"
      : "Process " + id.slice(0, 8);
  };
  return (
    <Part id="resources" title="Processes" note="LATEST SAMPLE">
      <Pending live={samples} id="resources" what="resource samples" />
      <Freshness live={samples} id="resources" />
      {samples.data()
        ? (
          <Table
            id="resource-table"
            rows={samples.data()!}
            keyOf={(sample) => sample.instance_id}
            empty="No online process has reported samples yet."
            columns={[
              { label: "Process", flex: 1.3, text: (sample) => roles(sample.instance_id) },
              {
                label: "CPU",
                flex: 0.6,
                figure: true,
                text: (sample) =>
                  sample.cpu_percent == null ? "—" : count(sample.cpu_percent) + "%",
              },
              {
                label: "Memory",
                flex: 0.7,
                figure: true,
                text: (sample) => bytes(sample.resident_bytes),
              },
              {
                label: "Host available",
                flex: 1.2,
                text: (sample) =>
                  bytes(sample.available_bytes) + " of " + bytes(sample.total_bytes),
              },
              {
                label: "Video jobs",
                flex: 0.7,
                figure: true,
                text: (sample) => count(sample.video_jobs),
              },
              { label: "Sampled", text: (sample) => when(sample.sampled_at) },
            ]}
          />
        )
        : null}
      <Text style={[type.meta, { fontSize: 12 }]}>
        100% is one fully used logical processor, so a four-core host can read 400%. FFmpeg runs as
        its own process and is not in these figures.
      </Text>
    </Part>
  );
}
