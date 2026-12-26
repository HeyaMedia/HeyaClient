// The subtitles of a film or an episode, to add or delete one before playing it.
import { Scroll, signal, Text, untracked, View } from "nsh";
import { capitals, t } from "../i18n";
import { describe } from "../api/client";
import { codecName, trackLabel } from "../api/play";
import { deleteSubtitle, itemSubtitles } from "../api/subtitles";
import { Button } from "../components/Controls";
import { Modal } from "../components/Modal";
import { notify } from "../components/Toast";
import { mayFetchSubtitles } from "../api/rights";
import { FindSubtitles } from "../player/Tracks";
import { ink, row, type } from "../theme";
import { live } from "../api/live";
import { Pending } from "./admin/parts";

type Listed = Awaited<ReturnType<typeof itemSubtitles>>["subtitles"][number];
const origin = (entry: Listed) =>
  entry.downloaded ? t("Downloaded") : entry.external ? t("Beside the video") : t("In the video");

export function Subtitles(p: { id: string; file?: string; title: string; close: () => void }) {
  const state = live(() => itemSubtitles(untracked(() => p.id), untracked(() => p.file)));
  // The first press asks, the second deletes.
  const asking = signal("");
  async function discard(id: string) {
    if (untracked(asking) !== id) return asking.set(id);
    asking.set("");
    const file = untracked(state.data)?.file_id;
    if (!file) return;
    try {
      await deleteSubtitle(file, id);
      notify(t("Deleted the subtitle"));
    } catch (e) {
      notify(t("Could not delete the subtitle. {describe}", { describe: describe(e) }), {
        tone: "poor",
      });
    }
    await state.refresh();
  }
  return (
    <Modal
      tall
      label={t("Subtitles")}
      eyebrow={capitals(t("Subtitles"))}
      title={p.title}
      closeId="close-subtitles"
      close={p.close}
      width={560}
    >
      <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 20, gap: 14 }}>
        <Pending live={state} id="item-subtitles" what={t("the subtitles")} />
        {state.data() && mayFetchSubtitles()
          ? (
            <View style={{ paddingBottom: 8, borderBottomWidth: 1, borderColor: ink.rule }}>
              <FindSubtitles
                target={{ item: p.id, file: state.data()!.file_id }}
                select={() => void state.refresh()}
              />
            </View>
          )
          : null}
        {state.data() && !state.data()!.subtitles.length
          ? <Text style={type.meta}>{t("This file has no subtitles.")}</Text>
          : null}
        <Each of={state.data()?.subtitles ?? []} key={(entry) => String(entry.id)}>
          {(entry) => (
            <View testID={"item-subtitle-" + entry().id} style={[row, { gap: 12, minHeight: 40 }]}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[type.label, { numberOfLines: 1 }]}>
                  {trackLabel(entry(), "subtitles")}
                </Text>
                <Text style={[type.meta, { numberOfLines: 1 }]}>
                  {[
                    origin(entry()),
                    entry().downloaded?.release ?? codecName(entry().codec ?? undefined),
                    entry().forced ? t("Forced") : "",
                    entry().downloaded?.hearing_impaired ? t("Hearing impaired") : "",
                  ].filter(Boolean).join("  ·  ")}
                </Text>
              </View>
              {entry().downloaded?.removable
                ? (
                  <Button
                    small
                    quiet
                    id={"item-subtitle-delete-" + entry().id}
                    label={asking() === entry().downloaded!.id
                      ? t("Delete for everyone?")
                      : t("Delete")}
                    press={() => void discard(untracked(entry).downloaded!.id)}
                  />
                )
                : null}
            </View>
          )}
        </Each>
      </Scroll>
    </Modal>
  );
}
