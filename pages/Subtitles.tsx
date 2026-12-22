// The subtitles of a film or an episode, to add or delete one before playing it.
import { Scroll, signal, Text, untracked, View } from "nsh";
import { describe } from "../api/client";
import { codecName, trackLabel } from "../api/play";
import { deleteSubtitle, itemSubtitles } from "../api/subtitles";
import { Button, Circle } from "../components/Controls";
import { Modal } from "../components/Modal";
import { notify } from "../components/Toast";
import { FindSubtitles } from "../player/Tracks";
import { ink, row, type } from "../theme";
import { live } from "../api/live";
import { Pending } from "./admin/parts";

export function SubtitlesButton(
  p: { id: string; file?: string; title: string; round?: boolean },
) {
  const open = signal(false);
  return (
    <>
      {p.round
        ? (
          <Circle
            filled
            id="item-subtitles"
            icon="captions"
            label="Subtitles"
            press={() => open.set(true)}
          />
        )
        : (
          <Button
            small
            id="item-subtitles"
            icon="captions"
            label="Subtitles"
            press={() => open.set(true)}
          />
        )}
      {open()
        ? <Subtitles id={p.id} file={p.file} title={p.title} close={() => open.set(false)} />
        : null}
    </>
  );
}

type Listed = Awaited<ReturnType<typeof itemSubtitles>>["subtitles"][number];
const origin = (t: Listed) =>
  t.downloaded ? "Downloaded" : t.external ? "Beside the video" : "In the video";

function Subtitles(p: { id: string; file?: string; title: string; close: () => void }) {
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
      notify("Deleted the subtitle");
    } catch (e) {
      notify("Could not delete the subtitle. " + describe(e), { tone: "poor" });
    }
    await state.refresh();
  }
  return (
    <Modal
      tall
      label="Subtitles"
      eyebrow="SUBTITLES"
      title={p.title}
      closeId="close-subtitles"
      close={p.close}
      width={560}
    >
      <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 20, gap: 14 }}>
        <Pending live={state} id="item-subtitles" what="the subtitles" />
        {state.data()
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
          ? <Text style={type.meta}>This file has no subtitles.</Text>
          : null}
        <Each of={state.data()?.subtitles ?? []} key={(t) => String(t.id)}>
          {(t) => (
            <View testID={"item-subtitle-" + t().id} style={[row, { gap: 12, minHeight: 40 }]}>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[type.label, { numberOfLines: 1 }]}>
                  {trackLabel(t(), "subtitles")}
                </Text>
                <Text style={[type.meta, { numberOfLines: 1 }]}>
                  {[
                    origin(t()),
                    t().downloaded?.release ?? codecName(t().codec ?? undefined),
                    t().forced ? "Forced" : "",
                    t().downloaded?.hearing_impaired ? "Hearing impaired" : "",
                  ].filter(Boolean).join("  ·  ")}
                </Text>
              </View>
              {t().downloaded?.removable
                ? (
                  <Button
                    small
                    quiet
                    id={"item-subtitle-delete-" + t().id}
                    label={asking() === t().downloaded!.id ? "Delete for everyone?" : "Delete"}
                    press={() => void discard(untracked(t).downloaded!.id)}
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
