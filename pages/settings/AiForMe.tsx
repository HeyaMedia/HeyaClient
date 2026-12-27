// Settings › AI › For me: whether this account uses AI, and what may be sent for it.
import { computed, untracked, View } from "nsh";
import { t } from "../../i18n";
import { accountAi, setAccountAi } from "../../api/ai";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { rights } from "../../api/rights";
import { Button } from "../../components/Controls";
import { notify } from "../../components/Toast";
import { openSection } from "../../store";
import { Notice, Panel, Pending } from "../admin/parts";
import { Group, Row, SwitchChoice } from "./controls";
import { RadioHostGroup } from "./RadioHostGroup";

export function AiForMePanel() {
  const state = live(() => accountAi());
  const offered = computed(() =>
    !!state.data() && !["not_allowed", "off"].includes(state.data()!.state)
  );
  const refused = computed(() => !!state.data() && !offered());
  const admin = computed(() => !!rights()?.admin);
  const hosts = computed(() =>
    !!state.data()?.on && state.data()!.state === "ready" && !!state.data()!.tasks?.includes("host")
  );
  const old = computed(() => state.error()?.status === 404);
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
    <Panel>
      <View style={{ maxWidth: 760, width: "100%", gap: 18 }}>
        {old()
          ? (
            <Notice
              id="ai-old-server"
              tone="fair"
              text={t("This server does not have AI settings yet. Update it to see them.")}
            />
          )
          : <Pending live={state} id="my-ai" what={t("AI settings")} />}
        {refused()
          ? (
            <Group>
              <Row
                id="my-ai-off"
                name={state.data()!.state === "off"
                  ? t("Off for this server")
                  : t("Not for your account")}
                description={state.data()!.state !== "off"
                  ? t("The administrator does not allow it for your account.")
                  : admin()
                  ? t("Add a key and turn it on in the tab Provider.")
                  : t("The administrator has not turned this on.")}
              >
                {admin() && state.data()!.state === "off"
                  ? (
                    <Button
                      small
                      id="my-ai-provider"
                      label={t("Open Provider")}
                      press={() => openSection("Settings", "AI provider")}
                    />
                  )
                  : null}
              </Row>
            </Group>
          )
          : null}
        {offered()
          ? (
            <Group>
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
        {hosts() ? <RadioHostGroup /> : null}
      </View>
    </Panel>
  );
}
