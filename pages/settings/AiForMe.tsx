// Settings › Server: whether this account uses AI, and what may be sent for it.
import { computed, untracked } from "nsh";
import { t } from "../../i18n";
import { accountAi, setAccountAi } from "../../api/ai";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { notify } from "../../components/Toast";
import { Group, SwitchChoice } from "./controls";

/** Shows only where there is something to choose: an administrator allowed AI and turned it on. */
export function AiForMe() {
  const state = live(() => accountAi());
  const offered = computed(() =>
    !!state.data() && !["not_allowed", "off"].includes(state.data()!.state)
  );
  async function change(part: { on?: boolean; may_use_history?: boolean }) {
    const { on, may_use_history } = untracked(state.data)!;
    try {
      state.set(await setAccountAi({ on, may_use_history, ...part }));
    } catch (e) {
      notify(failure(e).message, { tone: "poor" });
      void state.refresh();
    }
  }
  return (
    <>
      {offered()
        ? (
          <Group title={t("AI")}>
            <SwitchChoice
              id="my-ai"
              name={t("Use AI for my account")}
              description={t("Off: nothing about you is sent, and the AI features go away.")}
              checked={state.data()!.on}
              change={(on) => void change({ on })}
            />
            {state.data()!.on
              ? (
                <SwitchChoice
                  id="my-ai-history"
                  name={t("AI may know what I played and watched")}
                  description={t(
                    "Makes answers fit you better. Your history then goes to the AI provider when a question needs it.",
                  )}
                  checked={state.data()!.may_use_history}
                  change={(may_use_history) => void change({ may_use_history })}
                />
              )
              : null}
          </Group>
        )
        : null}
    </>
  );
}
