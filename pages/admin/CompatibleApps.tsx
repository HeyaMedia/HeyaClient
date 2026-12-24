// Administration › Network: whether apps made for Jellyfin or Subsonic may use this server.
import { computed, Text, View } from "nsh";
import * as admin from "../../api/admin";
import { server } from "../../api/client";
import { live } from "../../api/live";
import { ink, type } from "../../theme";
import { Group, Row, SwitchChoice, Value } from "../settings/controls";
import { changes } from "./Engine";
import { plural } from "./format";
import { outcome } from "./parts";

/** What Heya still lacks, by the server's codes. */
const lacks: Record<string, string> = {
  age_limits: "The age limits of accounts do not reach these apps.",
  streams_by_device: "The server cannot count the streams of each device.",
  web_addresses: "Nobody has compared the addresses of these apps with those of Heya in a browser.",
  smaller_copies: "Music plays only in its original quality, so an account's limit cannot apply.",
  real_app: "Nobody has tried a real app with this server.",
};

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
    signIn: "with a Heya account.",
    load: () => admin.compatibleApps("jellyfin"),
  },
  {
    id: "subsonic",
    name: "Subsonic",
    signIn: "with a password that each person makes in Settings, Server. They play music only.",
    load: () => admin.compatibleApps("subsonic"),
  },
];

function AppSwitch(p: { kind: typeof kinds[number]; say: ReturnType<typeof outcome> }) {
  const { id, name, signIn, load } = p.kind;
  const state = live(load, () => 30_000);
  const change = changes(p.say, () => state.refresh());
  const missing = () => state.data()?.missing ?? [];
  // A server that already lets them in must be able to stop that.
  const offered = computed(() => !missing().length || !!state.data()?.enabled);
  const known = computed(() => !!state.data());
  const title = "Let " + name + " apps use this server";
  const about = () =>
    "Apps made for " + name + " sign in at " + server() + " " + signIn +
    (state.data()?.sign_ins ? " " + plural(state.data()!.sign_ins, "app") + " signed in now." : "");
  const choose = (enabled: boolean) =>
    void change.run(id, async () => {
      await admin.setCompatibleApps(id, enabled);
      return enabled
        ? "Apps made for " + name + " can now sign in."
        : "Apps made for " + name + " can no longer use this server.";
    });
  return (
    <>
      {known()
        ? (
          <View>
            {offered()
              ? (
                <SwitchChoice
                  id={id}
                  name={title}
                  description={about()}
                  checked={!!state.data()?.enabled}
                  change={choose}
                />
              )
              : (
                <Row id={id + "-missing"} name={title} description={about()}>
                  <Value text="Not available yet" tone="quiet" />
                </Row>
              )}
            {missing().length
              ? (
                <View style={{ gap: 4, paddingHorizontal: 18, paddingBottom: 14 }}>
                  <Text style={[type.label, { fontSize: 13 }]}>Heya still lacks this:</Text>
                  <Each of={missing()} key={(code) => code}>
                    {(code) => (
                      <Text style={[type.meta, { color: ink.secondary }]}>
                        {"•  " + (lacks[code()] ?? code())}
                      </Text>
                    )}
                  </Each>
                </View>
              )
              : null}
          </View>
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
      <Group title="Other apps">
        {kinds.map((kind) => <AppSwitch kind={kind} say={say} />)}
      </Group>
    </View>
  );
}
