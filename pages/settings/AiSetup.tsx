// What to paste into an AI app that connects to this account.
import { signal, Text, untracked, View } from "nsh";
import { capitals, later, t } from "../../i18n";
import { Button } from "../../components/Controls";
import { copyText, notify } from "../../components/Toast";
import { ink, rounding, row, slab, type } from "../../theme";
import { Segments } from "./controls";

export const refused = () =>
  notify(t("The clipboard refused the text. Select it and copy it by hand."), { tone: "poor" });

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
