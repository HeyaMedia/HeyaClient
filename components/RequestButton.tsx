// The button that asks for a title the library lacks, and what became of it.
import { cleanup, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../i18n";
import { ask, mayRequest, readRequests, type Wanted, type Wish, wishFor } from "../api/requests";
import { describe } from "../api/client";
import { ink, row, type } from "../theme";
import { Button } from "./Controls";
import { Icon } from "./Icon";
import { openById } from "./KnownFor";
import { notify } from "./Toast";

/** What a person reads for each state. */
export const states: Record<Wish["state"], string> = {
  asked: later("Requested"),
  approved: later("Approved"),
  loading: later("Downloading"),
  in_library: later("In your library"),
  declined: later("Declined"),
};
export const tint = (state: Wish["state"]) =>
  state === "declined" ? ink.poor : state === "in_library" ? ink.good : ink.secondary;

/** Reads the states when a page opens that can show the button. */
export function useRequests() {
  let gone = false;
  // The request writes signals, which a component must not do while it draws.
  queueMicrotask(() => {
    if (!gone) void readRequests();
  });
  cleanup(() => (gone = true));
}

/** Shows nothing without HeyArr, and for an account that may not ask. */
export function RequestButton(
  p: { id: string; title: string; released?: string | null; wanted: Wanted },
) {
  const busy = signal(false);
  async function press() {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      const wish = await ask(p.wanted);
      notify(
        wish.state === "in_library"
          ? t("{title} is in your library already.", { title: p.title })
          : t("Requested {title}.", { title: p.title }),
        { tone: "good" },
      );
    } catch (e) {
      notify(describe(e));
    } finally {
      busy.set(false);
    }
  }
  const wish = () => wishFor(p.wanted, p);
  return (
    <>
      {!mayRequest() ? null : wish()?.item_id && wish()!.state === "in_library"
        ? (
          <Button
            small
            id={"request-open-" + p.id}
            label={t("Open")}
            about={p.title}
            press={() => void openById(wish()!.item_id!)}
          />
        )
        : wish()
        ? (
          <View testID={"request-state-" + p.id} style={[row, { gap: 6, minHeight: 39 }]}>
            <Icon
              name={wish()!.state === "declined" ? "close" : "check"}
              size={14}
              color={tint(wish()!.state)}
            />
            <Text style={[type.meta, { color: tint(wish()!.state) }]}>
              {said(states[wish()!.state])}
            </Text>
          </View>
        )
        : (
          <Button
            small
            id={"request-" + p.id}
            label={busy() ? t("Requesting…") : t("Request")}
            about={p.title}
            disabled={busy()}
            press={() => void press()}
          />
        )}
    </>
  );
}
