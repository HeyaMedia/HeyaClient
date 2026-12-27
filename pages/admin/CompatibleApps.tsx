// Whether other apps may use this server: those made for Jellyfin or Subsonic (Administration ›
// Network) and AI apps (Settings › AI › Apps).
import { computed, View } from "nsh";
import { later, plural, said, sentences, t } from "../../i18n";
import * as admin from "../../api/admin";
import { server } from "../../api/client";
import { live, onNews } from "../../api/live";
import { refreshRights } from "../../api/rights";
import { Group, SwitchChoice } from "../settings/controls";
import { changes } from "./changes";
import { outcome } from "./parts";

type Kind = admin.AppKind;
// `load` stays the same function, so the page shows its last answer when it opens again.
const kinds: {
  id: Kind;
  name: string;
  signIn: string;
  load: () => ReturnType<typeof admin.compatibleApps>;
}[] = [
  {
    id: "jellyfin",
    name: "Jellyfin",
    signIn: later("Apps made for {name} sign in at {server} with a Heya account."),
    load: () => admin.compatibleApps("jellyfin"),
  },
  {
    id: "subsonic",
    name: "Subsonic",
    signIn: later(
      "Apps made for {name} sign in at {server} with a password that each person makes in Settings, Server. They play music only.",
    ),
    load: () => admin.compatibleApps("subsonic"),
  },
];
const aiApps: (typeof kinds)[number] = {
  id: "mcp",
  name: "AI",
  signIn: later(
    "AI apps that know MCP can then search, make playlists and play music for a person. Each person connects their own.",
  ),
  load: () => admin.compatibleApps("mcp"),
};

function AppSwitch(
  p: { kind: (typeof kinds)[number]; say: ReturnType<typeof outcome>; changed?: () => void },
) {
  const { id, name, signIn, load } = p.kind;
  const state = live(load, onNews);
  const change = changes(p.say, () => state.refresh());
  const known = computed(() => !!state.data());
  const title = t("Let {name} apps use this server", { name });
  const about = () =>
    sentences(
      said(signIn, { name, server: server() }),
      state.data()?.sign_ins
        ? id === "mcp"
          ? plural(state.data()!.sign_ins, "{n} app is connected.", "{n} apps are connected.")
          : plural(state.data()!.sign_ins, "{n} app signed in now.", "{n} apps signed in now.")
        : "",
    );
  const choose = (enabled: boolean) =>
    void change.run(id, async () => {
      await admin.setCompatibleApps(id, enabled);
      refreshRights();
      p.changed?.();
      if (id === "mcp") {
        return enabled
          ? t("AI apps can now use this server.")
          : t("AI apps can no longer use this server.");
      }
      return enabled
        ? t("Apps made for {name} can now sign in.", { name })
        : t("Apps made for {name} can no longer use this server.", { name });
    });
  return (
    <>
      {known()
        ? (
          <SwitchChoice
            id={id}
            name={title}
            description={about()}
            checked={!!state.data()?.enabled}
            change={choose}
          />
        )
        : null}
    </>
  );
}

export function CompatibleApps() {
  const say = outcome();
  return (
    <View style={{ gap: 12 }}>
      {say.view("apps-outcome")}
      <Group title={t("Other apps")}>
        <Each of={kinds}>{(kind) => <AppSwitch kind={kind()} say={say} />}</Each>
      </Group>
    </View>
  );
}

/** The same for AI apps. `changed` runs once the server took the choice. */
export function AllowAiApps(p: { changed: () => void }) {
  const say = outcome();
  return (
    <View style={{ gap: 12 }}>
      {say.view("apps-outcome")}
      <Group title={t("For everyone")}>
        <AppSwitch kind={aiApps} say={say} changed={p.changed} />
      </Group>
    </View>
  );
}
