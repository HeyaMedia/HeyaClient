// Administration › Streaming: active playback sessions with their plans and
// transfer figures, a confirmed stop, the conversion settings (Engine.tsx),
// and the serving process's FFmpeg devices and measured conversion paths.
import { computed, Text, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import * as admin from "../../api/admin";
import { type Live, live } from "../../api/live";
import type { Playback } from "../../api/admin";
import type { Diagnostics } from "../../api/types";
import { Conversions, Previews, SkipMarkers, VideoCache } from "./Engine";
import { Playing } from "./Playing";
import { Badge, Freshness, outcome, Panel, Part, Pending, Table } from "./parts";
import { count, engine } from "./format";

function Sessions(p: { say: ReturnType<typeof outcome>; sessions: Live<Playback[]> }) {
  const sessions = p.sessions;
  return (
    <Part
      id="playback-sessions"
      title="Playback sessions"
      note={sessions.data() ? count(sessions.data()!.length) : undefined}
      extra={
        <Button
          small
          id="playback-refresh"
          icon="restart"
          label="Refresh"
          press={() => void sessions.refresh()}
        />
      }
    >
      <Pending live={sessions} id="playback" what="playback sessions" />
      <Freshness live={sessions} id="playback" />
      {sessions.data() && !sessions.data()!.length
        ? (
          <Text style={type.meta}>
            Nothing plays through the server right now. Streams appear here as they start.
          </Text>
        )
        : null}
      <Playing sessions={sessions} say={p.say} />
    </Part>
  );
}

type Path = Diagnostics["benchmarks"][string][number];
/** Why the server uses a measured path. An older server does not say. */
const uses: Record<NonNullable<Path["chosen"]>, string> = {
  on_card: "All on the graphics card",
  least_processor: "Least work for the processor",
  fastest: "Fastest: none keeps up",
  processor: "No graphics card can do this",
};
const reasonFor = (path: Path) => path.chosen && uses[path.chosen];

function Hardware(p: { hardware: Live<Diagnostics> }) {
  const hardware = p.hardware;
  const workloads = computed(() =>
    Object.entries(hardware.data()?.benchmarks ?? {}).map(
      ([key, paths]) =>
        [
          key,
          [...paths].sort((a, b) => Number(b.usable) - Number(a.usable)),
        ] as const,
    )
  );
  const active = () => Object.entries(hardware.data()?.active ?? {}).filter(([, n]) => n > 0);
  return (
    <Part
      id="hardware"
      title="Hardware"
      note="SERVING PROCESS"
      extra={
        <Button
          small
          id="hardware-refresh"
          icon="restart"
          label="Refresh"
          press={() => void hardware.refresh()}
        />
      }
    >
      <Pending live={hardware} id="hardware" what="hardware" />
      <Freshness live={hardware} id="hardware" />
      {hardware.data()
        ? (
          <View style={{ gap: 18 }}>
            <Text style={[type.meta, { lineHeight: 19 }]}>
              On the first conversion of each kind, Heya measures the path with the least work for
              the processor first, and uses the first one that keeps up with playback. It measures
              the others only when that one fails or is busy. A failed path waits three minutes
              before another try.
            </Text>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Badge
                id="hardware-cooling"
                label={count(hardware.data()!.cooling_down) + " paths cooling down"}
                tone={hardware.data()!.cooling_down ? "fair" : "quiet"}
              />
              <Badge
                label={active().length
                  ? active().map(([k, n]) => k + " " + count(n)).join(" · ")
                  : "No conversions running"}
                tone={active().length ? "accent" : "quiet"}
              />
            </View>
            <Table
              id="device-table"
              rows={hardware.data()!.devices}
              keyOf={(d) => d.id}
              empty="No conversion devices reported on the serving process."
              columns={[
                { label: "Device", flex: 1.8, text: (d) => d.name },
                { label: "Engine", flex: 1, text: (d) => engine(d.engine) },
                {
                  label: "Decode",
                  flex: 0.6,
                  cell: (d) => (
                    <Badge label={d.decode ? "Yes" : "No"} tone={d.decode ? "good" : "quiet"} />
                  ),
                },
                {
                  label: "Encode",
                  flex: 0.6,
                  cell: (d) => (
                    <Badge label={d.encode ? "Yes" : "No"} tone={d.encode ? "good" : "quiet"} />
                  ),
                },
              ]}
            />
            <Text style={[type.mono, { fontSize: 10.5 }]}>MEASURED PATHS</Text>
            {workloads().length
              ? (
                <View style={{ gap: 10 }}>
                  <Each of={workloads()} key={(w) => w[0]}>
                    {(w) => (
                      <View
                        style={{
                          gap: 6,
                          padding: 12,
                          borderRadius: radius.button,
                          backgroundColor: ink.surface,
                        }}
                      >
                        <Text
                          style={[type.mono, {
                            fontSize: 10.5,
                            color: ink.text,
                            letterSpacing: 0.4,
                          }]}
                        >
                          {w()[0]}
                        </Text>
                        <Each of={w()[1]} key={(m) => m.decoder + ">" + m.encoder}>
                          {(m) => (
                            <View style={[row, { gap: 10 }]}>
                              <Text
                                style={[type.label, {
                                  flex: 1,
                                  fontSize: 13,
                                  fontWeight: 480,
                                  color: m().usable ? ink.text : ink.muted,
                                }]}
                              >
                                {m().decoder + " → " + m().encoder}
                              </Text>
                              {reasonFor(m())
                                ? (
                                  <>
                                    <Text style={[type.meta, { fontSize: 12 }]}>
                                      {reasonFor(m())}
                                    </Text>
                                    <Badge label="In use" tone="good" />
                                  </>
                                )
                                : m().usable
                                ? null
                                : <Badge label="Failed" tone="poor" />}
                              <Text
                                style={[type.time, {
                                  width: 70,
                                  textAlign: "right",
                                  color: ink.secondary,
                                }]}
                              >
                                {count(m().elapsed_ms) + " ms"}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    )}
                  </Each>
                </View>
              )
              : (
                <Text style={type.meta}>
                  No conversion has run on this process yet, so nothing is measured. Measurements
                  last 30 minutes.
                </Text>
              )}
          </View>
        )
        : null}
    </Part>
  );
}

export function StreamingPanel() {
  const say = outcome();
  const sessions = live(admin.playback, () => 5000);
  const hardware = live(admin.hardware, () => 10000);
  const totals = () => {
    const list = sessions.data() ?? [];
    const transcoding = list.filter((s) => s.plan.action === "transcode").length;
    const cooling = hardware.data()?.cooling_down ?? 0;
    return [
      { label: "Active streams", value: count(list.length) },
      {
        label: "Transcoding",
        value: count(transcoding),
        color: transcoding ? ink.fair : undefined,
      },
      { label: "Hardware devices", value: count(hardware.data()?.devices.length ?? 0) },
      { label: "Cooling down", value: count(cooling), color: cooling ? ink.fair : undefined },
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger cells={totals()} />
      </View>
      <Panel wide>
        {say.view("streaming-outcome")}
        <Sessions say={say} sessions={sessions} />
        <Conversions say={say} />
        <VideoCache say={say} />
        <Previews say={say} />
        <SkipMarkers say={say} />
        <Hardware hardware={hardware} />
      </Panel>
    </View>
  );
}
