// Settings › AI › Apps: AI apps that use this account through MCP, and what to paste into them.
import { computed, signal, untracked, View } from "nsh";
import { t } from "../../i18n";
import { accountMcp, setAccountMcp } from "../../api/ai";
import { failure, type Schema, server } from "../../api/client";
import { type Live, live } from "../../api/live";
import { rights } from "../../api/rights";
import { Button } from "../../components/Controls";
import { copyText, notify } from "../../components/Toast";
import { refused } from "./AiSetup";
import { AllowAiApps } from "../admin/CompatibleApps";
import { Notice, Panel, Pending } from "../admin/parts";
import { AppTokens } from "../admin/Tokens";
import { Group, Row, SwitchChoice } from "./controls";

type Status = Schema["McpStatus"];
/** Undefined data on a server that does not know MCP. */
export const mcpStatus = (): Live<Status> => live(() => accountMcp());
const mcpAddress = (status: Status) => server().replace(/\/+$/, "") + status.path;

/** Who may use AI apps, the switch of the account, and the way to connect one. */
export function AiAppsPanel() {
  const status = mcpStatus();
  const admin = computed(() => !!rights()?.admin);
  const old = computed(() => status.error()?.status === 404);
  const known = computed(() => !!status.data());
  // An administrator has the switch for it right above.
  const hidden = computed(() => admin() && !status.data()?.enabled);
  const connecting = signal("");
  async function change(on: boolean) {
    try {
      status.set(await setAccountMcp(on));
    } catch (e) {
      notify(failure(e).message, { tone: "poor" });
      void status.refresh();
    }
  }
  return (
    <Panel>
      <View style={{ maxWidth: 760, width: "100%", gap: 18 }}>
        {old()
          ? (
            <Notice
              id="mcp-old-server"
              tone="fair"
              text={t("This server does not work with AI apps yet. Update it first.")}
            />
          )
          : <Pending live={status} id="my-mcp" what={t("AI apps")} />}
        {known() && admin() ? <AllowAiApps changed={() => void status.refresh()} /> : null}
        {known() && !hidden()
          ? (
            <Group
              title={t("For me")}
              footer={t(
                "Works with apps that take a token, such as Claude Code. ChatGPT and Claude on the web do not take one yet.",
              )}
            >
              {status.data()!.enabled && status.data()!.allowed
                ? (
                  <>
                    <SwitchChoice
                      id="my-mcp"
                      name={t("Let AI apps use my account")}
                      description={t(
                        "They can search, change your playlists and play music for you. They cannot delete media or change settings.",
                      )}
                      checked={status.data()!.on}
                      change={(on) => void change(on)}
                    />
                    {status.data()!.on
                      ? (
                        <>
                          <Row
                            id="mcp-address"
                            name={t("Address")}
                            description={mcpAddress(status.data()!)}
                          >
                            <Button
                              small
                              id="mcp-copy"
                              label={t("Copy")}
                              about={t("Address")}
                              press={async () => {
                                const address = mcpAddress(untracked(status.data)!);
                                if (
                                  !await copyText(address, t("The address is on the clipboard."))
                                ) {
                                  refused();
                                }
                              }}
                            />
                          </Row>
                          <Row
                            name={t("Connect an app")}
                            description={t(
                              "Heya makes a token and shows what to paste into the app.",
                            )}
                          >
                            <Button
                              small
                              id="mcp-connect"
                              label={t("Connect")}
                              press={() => connecting.set(mcpAddress(untracked(status.data)!))}
                            />
                          </Row>
                        </>
                      )
                      : null}
                  </>
                )
                : (
                  <Row
                    id="mcp-off"
                    name={status.data()!.enabled
                      ? t("Not for your account")
                      : t("Off for this server")}
                    description={status.data()!.enabled
                      ? t("The administrator does not allow it for your account.")
                      : t("The administrator has not turned this on.")}
                  />
                )}
            </Group>
          )
          : null}
        <AppTokens connecting={connecting} />
      </View>
    </Panel>
  );
}
