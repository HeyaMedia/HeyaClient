// Settings › Server: AI apps that use this account through MCP, and what to paste into them.
import { computed, signal, Text, untracked, View } from "nsh";
import { capitals, later, t } from "../../i18n";
import { accountMcp, setAccountMcp } from "../../api/ai";
import { failure, type Schema, server } from "../../api/client";
import { type Live, live } from "../../api/live";
import { rights } from "../../api/rights";
import { Button } from "../../components/Controls";
import { copyText, notify } from "../../components/Toast";
import { ink, rounding, row, slab, type } from "../../theme";
import { Group, Row, Segments, SwitchChoice } from "./controls";

type Status = Schema["McpStatus"];
/** Undefined data on a server that does not know MCP. */
export const mcpStatus = (): Live<Status> => live(() => accountMcp());
export const mcpAddress = (status: Status) => server().replace(/\/+$/, "") + status.path;
export const mcpWorks = (status?: Status) => !!status?.enabled && status.allowed && status.on;

const refused = () =>
  notify(t("The clipboard refused the text. Select it and copy it by hand."), { tone: "poor" });

/** The switch of the account, and the way to connect an app. */
export function AiApps(p: { status: Live<Status>; connect: () => void }) {
  const status = p.status;
  // Only an administrator can do something about a server where it is off.
  const seen = computed(() => {
    const now = status.data();
    return !!now?.allowed && (now.enabled || !!rights()?.admin);
  });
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
      {seen()
        ? (
          <Group
            title={t("AI apps")}
            footer={t(
              "Works with apps that take a token, such as Claude Code. ChatGPT and Claude on the web do not take one yet.",
            )}
          >
            {status.data()!.enabled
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
                              if (!await copyText(address, t("The address is on the clipboard."))) {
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
                            press={p.connect}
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
                  name={t("Off for this server")}
                  description={t("You can turn it on in Administration › Network.")}
                />
              )}
          </Group>
        )
        : null}
    </>
  );
}

const kinds: string[] = [later("Claude Code"), later("Other apps")];

/** What to paste into an AI app, with the address and the new token in it. */
export function Setup(p: { address: string; token: string }) {
  const kind = signal(kinds[0]!);
  const text = () =>
    kind() === kinds[0]
      ? `claude mcp add --transport http heya ${p.address} --header "Authorization: Bearer ${p.token}"`
      : JSON.stringify(
        {
          mcpServers: {
            heya: {
              type: "http",
              url: p.address,
              headers: { Authorization: "Bearer " + p.token },
            },
          },
        },
        null,
        2,
      );
  return (
    <View style={{ gap: 10 }}>
      <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(t("For an AI app"))}</Text>
      <Segments
        name={t("For an AI app")}
        id="mcp-kind"
        options={kinds}
        value={kind()}
        choose={(v) => kind.set(v)}
      />
      <View
        style={{
          padding: 14,
          ...rounding.button,
          backgroundColor: ink.surface,
          ...slab(),
          borderWidth: 1,
          borderColor: ink.rule,
        }}
      >
        <Text
          testID="mcp-setup"
          style={[type.mono, { fontSize: 11, color: ink.text, userSelect: "text" }]}
        >
          {text()}
        </Text>
      </View>
      <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
        <Text style={[type.meta, { flex: 1, minWidth: 200 }]}>
          {kind() === kinds[0]
            ? t("Run this command once in a terminal.")
            : t("Put this into the file where the app lists its MCP servers.")}
        </Text>
        <Button
          small
          id="mcp-setup-copy"
          label={t("Copy")}
          about={kind()}
          press={async () => {
            if (!await copyText(untracked(text), t("It is on the clipboard."))) refused();
          }}
        />
      </View>
    </View>
  );
}
