// Settings › AI: whether this account uses AI, what may be sent for it, its radio host and its AI
// apps. What counts for the whole server is in Administration › AI.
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
import { MyAiApps } from "./AiApps";
import { Group, Row, SwitchChoice } from "./controls";
import { RadioHostGroup } from "./RadioHostGroup";

/** The way to the page of the server, for administrators. */
function OpenServerAi(p: { label: string }) {
  return (
    <Button
      small
      id="my-ai-server"
      label={p.label}
      about={t("AI for the whole server")}
      press={() => openSection("Settings", "AI provider")}
    />
  );
}

export function AiForMePanel() {
  const state = live(() => accountAi());
  // The video assistant can give local answers without a provider key.
  const off = computed(() => {
    const ai = state.data();
    return !!ai && (ai.state === "off" || ai.state === "no_key" && !ai.watch);
  });
  const offered = computed(() => !!state.data() && !off() && state.data()!.state !== "not_allowed");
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
                name={off()
                  ? t("AI is off on this server.")
                  : t("The administrator does not allow AI for your account.")}
              >
                {admin() ? <OpenServerAi label={t("Set up AI")} /> : null}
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
        <MyAiApps />
        {admin() && offered()
          ? (
            <Group>
              <Row
                name={t("AI for the whole server")}
                description={t(
                  "The provider and its key, the cost, the features and who may use AI.",
                )}
              >
                <OpenServerAi label={t("Open")} />
              </Row>
            </Group>
          )
          : null}
      </View>
    </Panel>
  );
}
