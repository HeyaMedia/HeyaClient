// One line on what a kind of background work does now, for the page of its settings.
import { Text, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { openSection } from "../../store";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { Badge } from "./parts";
import { count, plural } from "./format";

export function WorkNow(p: { queue: string }) {
  const queues = live(admin.queues, () => 10_000);
  const queue = () => queues.data()?.find((q) => q.name === p.queue);
  const state = (): [string, "quiet" | "good" | "fair" | "accent"] =>
    queue()!.paused
      ? ["Paused", "fair"]
      : queue()!.running
      ? ["Running", "accent"]
      : queue()!.waiting
      ? ["Waiting", "quiet"]
      : ["Nothing to do", "good"];
  const text = () => {
    const q = queue()!;
    const failed = q.discarded ? " " + plural(q.discarded, "job") + " failed." : "";
    if (!q.running && !q.waiting) return "No job waits." + failed;
    return count(q.running) + " running, " + count(q.waiting) + " waiting." +
      (q.paused ? " They wait until you resume this work." : "") + failed;
  };
  return (
    <If when={queue()}>
      {() => (
        <View
          testID={"work-now-" + p.queue}
          style={[row, {
            gap: 12,
            flexWrap: "wrap",
            padding: 12,
            borderRadius: radius.button,
            backgroundColor: ink.surface,
          }]}
        >
          <View>
            <Badge label={state()[0]} tone={state()[1]} />
          </View>
          <Text style={[type.body, { flex: 1, minWidth: 160 }]}>{text()}</Text>
          <Button
            small
            quiet
            id={"work-now-open-" + p.queue}
            label="Open Activity"
            press={() => openSection("Settings", "Activity")}
          />
        </View>
      )}
    </If>
  );
}
