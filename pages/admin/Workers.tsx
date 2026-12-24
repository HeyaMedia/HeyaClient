// Administration › Jobs: how many jobs of each queue run at once.
import { signal, Text, untracked, View } from "nsh";
import { center, ink, radius, row, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { Group } from "../settings/controls";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import { type outcome, Part, Pending } from "./parts";
import { count, named } from "./format";

const divided = () => ({
  paddingHorizontal: 18,
  paddingVertical: 12,
  gap: 12,
  flexWrap: "wrap" as const,
  borderTopWidth: 1,
  borderColor: ink.rule,
});

export function Step(
  p: { id: string; label: string; sign: string; disabled: boolean; press: () => void },
) {
  return (
    <Tap
      id={p.id}
      label={p.label}
      disabled={p.disabled}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[center, {
        width: 36,
        height: 36,
        borderRadius: radius.button,
        backgroundColor: ink.page,
        opacity: p.disabled ? 0.4 : 1,
      }]}
    >
      <Text style={type.title}>{p.sign}</Text>
    </Tap>
  );
}

export function Workers(p: { say: ReturnType<typeof outcome> }) {
  const workers = live(admin.workers, () => 30000);
  const busy = signal("");
  async function set(queue: string, number: number | null) {
    if (untracked(busy)) return;
    busy.set(queue);
    try {
      workers.set(await admin.setWorkers({ [queue]: number }));
    } catch (e) {
      p.say.say(describe(e), "poor");
    } finally {
      busy.set("");
    }
  }
  return (
    <Part id="workers" title="Jobs at once">
      <Pending live={workers} id="workers" what="worker counts" />
      {workers.data()
        ? (
          <Group footer="More jobs at once finish sooner and load the server and its disks more. A change applies within seconds.">
            <Each of={workers.data()!} key={(q) => q.queue}>
              {(q) => (
                <View style={[row, divided()]}>
                  <View style={{ flex: 1, minWidth: 150, gap: 3 }}>
                    <Text style={[type.title, { fontSize: 14 }]}>{named(q().queue)}</Text>
                    <Text style={[type.meta, { fontSize: 12 }]}>
                      {"Default " + count(q().default) + ", at most " + count(q().max)}
                    </Text>
                  </View>
                  {q().workers === q().default ? null : (
                    <Button
                      small
                      id={"workers-default-" + q().queue}
                      label="Use default"
                      disabled={!!busy()}
                      press={() => void set(q().queue, null)}
                    />
                  )}
                  <View style={[row, { gap: 8 }]}>
                    <Step
                      id={"workers-fewer-" + q().queue}
                      label={"Fewer jobs at once for " + named(q().queue)}
                      sign="−"
                      disabled={!!busy() || q().workers <= 1}
                      press={() => void set(q().queue, q().workers - 1)}
                    />
                    <Text
                      testID={"workers-" + q().queue}
                      style={[type.time, { minWidth: 28, textAlign: "center" }]}
                    >
                      {count(q().workers)}
                    </Text>
                    <Step
                      id={"workers-more-" + q().queue}
                      label={"More jobs at once for " + named(q().queue)}
                      sign="+"
                      disabled={!!busy() || q().workers >= q().max}
                      press={() => void set(q().queue, q().workers + 1)}
                    />
                  </View>
                </View>
              )}
            </Each>
          </Group>
        )
        : null}
    </Part>
  );
}
