// Administration › Hardware: what converts video, the devices the server found,
// and the conversion paths it has measured.
import { computed, Text, View } from "nsh";
import { capitals, later, said, t } from "../../i18n";
import { ink, rounding, row, slab, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import * as admin from "../../api/admin";
import { type Live, live } from "../../api/live";
import type { Diagnostics } from "../../api/types";
import { changes, type Say } from "./changes";
import { Badge, Choices, Explain, Freshness, outcome, Panel, Part, Pending, Table } from "./parts";
import { count, engine } from "./format";

type State = Awaited<ReturnType<typeof admin.conversions>>;
const engineLabel = (s: State) => {
  if (s.engine === "auto") return t("Automatic");
  const device = s.engines.find((e) => e.id === s.engine);
  return device ? engine(device.engine) : t("Processor only");
};

function RunOn(p: { say: Say; state: Live<State> }) {
  const { state } = p;
  const change = changes(p.say, () => state.refresh());
  return (
    <Part id="hardware-engine" title={t("Convert with")}>
      <Pending live={state} id="hardware-engine" what={t("conversion settings")} />
      <Freshness live={state} id="hardware-engine" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 8 }}>
            <Choices
              id="video-engine"
              label={t("Run on")}
              items={[
                { id: "auto", label: t("Automatic") },
                ...s().engines.map((e) => ({
                  id: e.id,
                  label: engine(e.engine) + (e.name ? " · " + e.name : ""),
                })),
                { id: "software", label: t("Processor only") },
              ]}
              value={s().engine}
              choose={(id) =>
                void change.run("engine", async () => {
                  await admin.setConversions({ engine: id });
                  return id === "auto"
                    ? t("Heya uses the path that asks the least of the processor.")
                    : id === "software"
                    ? t("New conversions use the processor only.")
                    : t("New conversions try this hardware first.");
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              {t(
                "Video that the chosen hardware cannot convert falls back to the processor. Streams that already play keep their path.",
              )}
            </Text>
          </View>
        )}
      </If>
    </Part>
  );
}

type Path = Diagnostics["benchmarks"][string][number];
/** Why the server uses a measured path. An older server does not say. */
const uses: Record<NonNullable<Path["chosen"]>, string> = {
  on_card: later("All on the graphics card"),
  least_processor: later("Least work for the processor"),
  fastest: later("Fastest: none keeps up"),
  processor: later("No graphics card can do this"),
};
const reasonFor = (path: Path) => path.chosen && said(uses[path.chosen]);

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
  return (
    <Part
      id="hardware"
      title={t("Devices")}
      extra={
        <Button
          small
          id="hardware-refresh"
          icon="restart"
          label={t("Refresh")}
          press={() => void hardware.refresh()}
        />
      }
    >
      <Pending live={hardware} id="hardware" what={t("hardware")} />
      <Freshness live={hardware} id="hardware" />
      {hardware.data()
        ? (
          <View style={{ gap: 18 }}>
            <Table
              id="device-table"
              rows={hardware.data()!.devices}
              keyOf={(d) => d.id}
              empty={t("No conversion devices reported on the serving process.")}
              columns={[
                { label: t("Device"), flex: 1.8, text: (d) => d.name },
                { label: t("Engine"), flex: 1, text: (d) => engine(d.engine) },
                {
                  label: t("Decode"),
                  flex: 0.6,
                  cell: (d) => (
                    <Badge
                      label={d.decode ? t("Yes") : t("No")}
                      tone={d.decode ? "good" : "quiet"}
                    />
                  ),
                },
                {
                  label: t("Encode"),
                  flex: 0.6,
                  cell: (d) => (
                    <Badge
                      label={d.encode ? t("Yes") : t("No")}
                      tone={d.encode ? "good" : "quiet"}
                    />
                  ),
                },
              ]}
            />
            <View style={{ gap: 5 }}>
              <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(t("Measured paths"))}</Text>
              <Text style={type.meta}>
                {t(
                  "One box for each kind of conversion. The time is for the same short piece of video, so less is better.",
                )}
              </Text>
            </View>
            {workloads().length
              ? (
                <View style={{ gap: 10 }}>
                  <Each of={workloads()} key={(w) => w[0]}>
                    {(w) => (
                      <View
                        style={{
                          gap: 6,
                          padding: 12,
                          ...rounding.button,
                          backgroundColor: ink.surface,
                          ...slab(),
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
                                    <Badge label={t("In use")} tone="good" />
                                  </>
                                )
                                : m().usable
                                ? null
                                : <Badge label={t("Failed")} tone="poor" />}
                              <Text
                                style={[type.time, {
                                  width: 70,
                                  textAlign: "right",
                                  color: ink.secondary,
                                }]}
                              >
                                {t("{n} ms", { n: count(m().elapsed_ms) })}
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
                  {t(
                    "No conversion has run on this process yet, so nothing is measured. Measurements last 30 minutes.",
                  )}
                </Text>
              )}
          </View>
        )
        : null}
    </Part>
  );
}

export function HardwarePanel() {
  const say = outcome();
  const state = live(admin.conversions, () => 10_000);
  const hardware = live(admin.hardware, () => 10_000);
  const running = () =>
    Object.entries(hardware.data()?.active ?? {}).filter(([, n]) => n > 0)
      .map(([name, n]) => engine(name) + " " + count(n)).join(" · ");
  const cooling = () => hardware.data()?.cooling_down ?? 0;
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger
          cells={[
            { label: t("Convert with"), value: state.data() ? engineLabel(state.data()!) : "—" },
            {
              label: t("Devices"),
              value: hardware.data() ? count(hardware.data()!.devices.length) : "—",
            },
            { label: t("Busy now"), value: hardware.data() ? running() || t("Nothing") : "—" },
            {
              label: t("Waiting after a fault"),
              value: hardware.data() ? count(cooling()) : "—",
              color: cooling() ? ink.fair : undefined,
            },
          ]}
        />
      </View>
      <Panel wide>
        <Explain
          id="hardware-about"
          text={[
            t("A graphics card converts video with far less work for the processor. Heya finds the devices by itself."),
            t("On the first conversion of each kind it measures the path with the least work for the processor, and uses the first one that keeps up with playback. It measures the others only when that one fails or is busy. A path that failed waits three minutes before another try."),
          ]}
        />
        {say.view("hardware-outcome")}
        <RunOn say={say} state={state} />
        <Hardware hardware={hardware} />
      </Panel>
    </View>
  );
}
