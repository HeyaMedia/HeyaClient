// One line on what a kind of background work does now, for the page of its settings.
import { Text, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import { ink, rounding, row, slab, type } from "../../theme";
import { Button } from "../../components/Controls";
import { openSection } from "../../store";
import * as admin from "../../api/admin";
import { live, whileWork } from "../../api/live";
import { Badge } from "./parts";
import { count } from "./format";

export function WorkNow(p: { queue: string }) {
  const queues = live(admin.queues, whileWork(10_000));
  const queue = () => queues.data()?.find((q) => q.name === p.queue);
  const state = (): [string, "quiet" | "good" | "fair" | "accent"] =>
    queue()!.paused
      ? [t("Paused"), "fair"]
      : queue()!.running
      ? [t("Running"), "accent"]
      : queue()!.waiting
      ? [t("Waiting"), "quiet"]
      : [t("Nothing to do"), "good"];
  const text = () => {
    const q = queue()!;
    const failed = q.discarded
      ? (" " + plural(q.discarded, "{n} job failed.", "{n} jobs failed."))
      : "";
    if (!q.running && !q.waiting) return t("No job waits.{failed}", { failed });
    return sentences(
      plural(q.running, "{n} running, {waiting} waiting.", "{n} running, {waiting} waiting.", {
        waiting: count(q.waiting),
      }),
      q.paused ? t("They wait until you resume this work.") : "",
      failed,
    );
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
            ...rounding.button,
            backgroundColor: ink.surface,
            ...slab(),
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
            label={t("Open Activity")}
            press={() => openSection("Settings", "Activity")}
          />
        </View>
      )}
    </If>
  );
}
