// The AI apps of a person, in Settings › AI: they use this account through MCP. Here is what to
// paste into them.
import { computed, signal, untracked } from "nsh";
import { t } from "../../i18n";
import { accountMcp, setAccountMcp } from "../../api/ai";
import { failure, type Schema, server } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { copyText, notify } from "../../components/Toast";
import { refused } from "./AiSetup";
import { Pending } from "../admin/parts";
import { AppTokens } from "../admin/Tokens";
import { Group, Row, SwitchChoice } from "./controls";

const mcpAddress = (status: Schema["McpStatus"]) => server().replace(/\/+$/, "") + status.path;

/** The switch of the account and the way to connect an app. Nothing where it may not use them. */
export function MyAiApps() {
  const status = live(() => accountMcp());
  // An older server does not know AI apps.
  const failed = computed(() => !!status.error() && status.error()!.status !== 404);
  const usable = computed(() => !!status.data()?.enabled && !!status.data()?.allowed);
  const on = computed(() => !!status.data()?.on);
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
    <>
      {failed() ? <Pending live={status} id="my-mcp" what={t("AI apps")} /> : null}
      {usable()
        ? (
          <Group
            title={t("My AI apps")}
            footer={t(
              "Works with apps that take a token, such as Claude Code. ChatGPT and Claude on the web do not take one yet.",
            )}
          >
            <SwitchChoice
              id="my-mcp"
              name={t("Let AI apps use my account")}
              description={t(
                "They can search, change your playlists and play music for you. They cannot delete media or change settings.",
              )}
              checked={on()}
              change={(on) => void change(on)}
            />
            {on()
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
                        if (!await copyText(address, t("The address is on the clipboard."))) {
                          refused();
                        }
                      }}
                    />
                  </Row>
                  <Row
                    name={t("Connect an app")}
                    description={t("Heya makes a token and shows what to paste into the app.")}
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
          </Group>
        )
        : null}
      {/* Outside the condition: inside, it starts over and forgets the app that was just made. */}
      <AppTokens connecting={connecting} shown={usable} />
    </>
  );
}
