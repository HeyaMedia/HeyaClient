// Administration › Streaming: active playback sessions with their plans and
// transfer figures, a confirmed stop, and the serving process's FFmpeg
// devices and measured conversion paths. Heya picks devices itself, so this
// page only reports them.
import { computed, Text, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import * as admin from "../../api/admin";
import { type Live, live } from "../../api/live";
import type { Playback } from "../../api/admin";
import type { Diagnostics } from "../../api/types";
import { Badge, confirmation, Freshness, outcome, Panel, Part, Pending, Table } from "./parts";
import {
  ago,
  bytes,
  count,
  engine,
  playbackAction,
  plural,
  problem,
  reason,
  stamp,
  when,
} from "./format";

const describePlan = (p: Playback) => {
  const media = p.plan.output;
  if (!media && p.plan.action !== "direct") return "Waiting for output details";
  const { container, video_codec, height, audio_codec, channels, kbps } = media ?? p.plan;
  return [
    container === "mpegts" ? "HLS" : container.toUpperCase(),
    video_codec ? video_codec.toUpperCase() + (height ? " " + height + "p" : "") : "",
    audio_codec ? audio_codec.toUpperCase() + (channels ? " " + channels + " ch" : "") : "",
    kbps ? count(kbps) + " kb/s" + (p.plan.action === "direct" ? "" : " target") : "",
  ].filter(Boolean).join(" · ");
};

function Sessions(p: { say: ReturnType<typeof outcome>; sessions: Live<Playback[]> }) {
  const confirm = confirmation();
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
      {sessions.data()
        ? (
          <Table
            id="playback-table"
            long
            rows={sessions.data()!}
            keyOf={(s) => s.id}
            empty="Nothing plays through the server right now. Active streams appear here as clients start playback."
            actionsWidth={96}
            columns={[
              {
                label: "Session",
                flex: 1.2,
                cell: (s) => (
                  <View style={{ gap: 4 }}>
                    <Text style={[type.title, { fontSize: 14 }]}>{s.title || s.username}</Text>
                    {s.title || s.client_name
                      ? (
                        <Text style={type.meta}>
                          {[s.title ? s.username : "", s.client_name].filter(Boolean).join(" · ")}
                        </Text>
                      )
                      : null}
                    <Text style={[type.meta, { fontSize: 11.5 }]}>
                      {"Started " + when(s.created_at)}
                    </Text>
                  </View>
                ),
              },
              {
                label: "Method",
                flex: 1.5,
                cell: (s) => (
                  <View style={{ gap: 4 }}>
                    <Badge
                      id={"playback-action-" + s.id}
                      label={playbackAction(s.plan.action)[0]}
                      tone={playbackAction(s.plan.action)[1]}
                    />
                    {s.plan.reasons.length
                      ? (
                        <Text style={[type.meta, { fontSize: 11.5 }]}>
                          {"Because of " + s.plan.reasons.map(reason).join(", ")}
                        </Text>
                      )
                      : null}
                  </View>
                ),
              },
              {
                label: "Output",
                flex: 1.6,
                text: (s) =>
                  describePlan(s) + (s.plan.tone_map ? " · tone mapped" : "") +
                  (s.plan.action === "transcode" && s.plan.deinterlace ? " · deinterlaced" : ""),
              },
              {
                label: "Activity",
                flex: 1.3,
                cell: (s) => (
                  <View style={{ gap: 4 }}>
                    <Text style={type.meta}>
                      {bytes(s.delivered_bytes) + " sent" +
                        (s.seeks ? " · " + plural(s.seeks, "seek") : "")}
                    </Text>
                    {s.last_segment != null
                      ? (
                        <Text style={type.meta}>
                          {"Segment " + count(s.last_segment) + (s.last_segment_kbps != null
                            ? " · " + count(s.last_segment_kbps) + " kb/s"
                            : "")}
                        </Text>
                      )
                      : null}
                    {s.last_read_at
                      ? <Text style={type.meta}>{"Read " + ago(stamp(s.last_read_at))}</Text>
                      : null}
                  </View>
                ),
              },
              {
                label: "Devices",
                flex: 1.1,
                cell: (s) =>
                  s.error_code ? <Badge label={problem(s.error_code)} tone="poor" /> : (
                    <Text
                      style={[type.label, {
                        fontSize: 13,
                        fontWeight: 480,
                        color: ink.secondary,
                      }]}
                    >
                      {s.decoder || s.encoder
                        ? [s.decoder, s.encoder].filter(Boolean).join(" → ")
                        : s.plan.action === "direct"
                        ? "Original file"
                        : "Not started"}
                    </Text>
                  ),
              },
            ]}
            actions={(s) => (
              <Button
                small
                id={"stop-playback-" + s.id}
                icon="close"
                label="Stop"
                press={() =>
                  confirm.ask({
                    title: "Stop playback",
                    text: "Stop " + (s.title ? "“" + s.title + "”" : "playback") + " for " +
                      s.username +
                      (s.client_name ? " on " + s.client_name : "") + " from " +
                      when(s.created_at) +
                      "? Its link stops working and segment work ends. The player can still play what it buffered.",
                    action: "Stop playback",
                    run: async () => {
                      await admin.stopPlayback(s.id);
                      p.say.say("The playback session of " + s.username + " is stopped.");
                      await sessions.refresh();
                    },
                  })}
              />
            )}
          />
        )
        : null}
      {confirm.view()}
    </Part>
  );
}

function Hardware(p: { hardware: Live<Diagnostics> }) {
  const hardware = p.hardware;
  const workloads = computed(() =>
    Object.entries(hardware.data()?.benchmarks ?? {}).map(
      ([key, paths]) =>
        [
          key,
          [...paths].sort((a, b) =>
            Number(b.usable) - Number(a.usable) || a.elapsed_ms - b.elapsed_ms
          ),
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
              Heya measures software, hardware and mixed paths on the first conversion of each kind
              and picks the fastest that works. A failed path waits three minutes before another
              try.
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
                          {(m, i) => (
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
                              {i() === 0 && m().usable
                                ? <Badge label="Fastest sample" tone="good" />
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
        <Hardware hardware={hardware} />
      </Panel>
    </View>
  );
}
