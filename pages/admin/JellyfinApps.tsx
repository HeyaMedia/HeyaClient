// Administration › Network: whether apps made for Jellyfin may use this server.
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
};

export function JellyfinApps() {
  const say = outcome();
  const state = live(admin.jellyfinApps, () => 30_000);
  const change = changes(say, () => state.refresh());
  const missing = () => state.data()?.missing ?? [];
  // A server that already lets them in must be able to stop that.
  const offered = computed(() => !missing().length || !!state.data()?.enabled);
  const about = () =>
    "Apps made for Jellyfin sign in at " + server() +
    " with a Heya account. Nobody has tried one yet, so none is known to work.";
  const choose = (enabled: boolean) =>
    void change.run("jellyfin", async () => {
      await admin.setJellyfinApps(enabled);
      return enabled
        ? "Apps made for Jellyfin can now sign in."
        : "Apps made for Jellyfin can no longer use this server.";
    });
  return (
    <View style={{ gap: 12 }}>
      {say.view("jellyfin-outcome")}
      {state.data()
        ? (
          <Group title="Other apps">
            {offered()
              ? (
                <SwitchChoice
                  id="jellyfin"
                  name="Let Jellyfin apps use this server"
                  description={about() +
                    (state.data()!.sign_ins
                      ? " " + plural(state.data()!.sign_ins, "app") + " signed in now."
                      : "")}
                  checked={state.data()!.enabled}
                  change={choose}
                />
              )
              : (
                <Row
                  id="jellyfin-missing"
                  name="Let Jellyfin apps use this server"
                  description={about()}
                >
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
          </Group>
        )
        : null}
    </View>
  );
}
