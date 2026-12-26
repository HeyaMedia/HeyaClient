// Administration › Network: whether new devices find this server on the home network.
import { signal, View } from "nsh";
import { t } from "../../i18n";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { Group, SwitchChoice } from "../settings/controls";
import { changes } from "./changes";
import { Notice, outcome, Pending } from "./parts";

export function Discovery() {
  const say = outcome();
  // The server needs a few seconds before a new choice takes effect.
  const settled = signal(true);
  const state = live(admin.discovery, () => settled() ? onNews() : 3000);
  const change = changes(say, () => state.refresh());
  const hidden = () => {
    const now = state.data();
    return !!now && now.enabled && !now.announcing && settled();
  };
  function choose(enabled: boolean) {
    settled.set(false);
    setTimeout(() => settled.set(true), 11_000);
    void change.run("discovery", async () => {
      await admin.setDiscovery(enabled);
      return enabled
        ? t("New devices on your home network can now find this server.")
        : t("New devices need the address of this server.");
    });
  }
  return (
    <View style={{ gap: 12 }}>
      {say.view("discovery-outcome")}
      <Pending live={state} id="discovery" what={t("the home network setting")} />
      {state.data()
        ? (
          <Group title={t("Home network")}>
            <SwitchChoice
              id="discovery"
              name={t("Let devices find this server")}
              description={t(
                "Announces the server as {name} on your home network. People still sign in with their account.",
                { name: state.data()!.name },
              )}
              checked={state.data()!.enabled}
              change={choose}
            />
          </Group>
        )
        : null}
      {hidden()
        ? (
          <Notice
            id="discovery-local"
            tone="fair"
            text={t(
              "Other devices cannot reach this server, so it is not announced. Set it to listen on its network address instead of 127.0.0.1.",
            )}
          />
        )
        : null}
    </View>
  );
}
