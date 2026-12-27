// Administration › Network: whether new devices find this server on the home network.
import { signal, View } from "nsh";
import { sentences, t } from "../../i18n";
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
  /** Why devices do not find the server, though they should. */
  const problem = () => {
    const now = state.data();
    if (!now || !settled()) return "";
    // A server before 0.1.14 does not say why.
    const own = now.state ?? (now.enabled && !now.announcing ? "only_here" : "off");
    const states = [own, now.jellyfin ?? "off"];
    if (states.includes("only_here")) {
      return t(
        "Other devices cannot reach this server, so it is not announced. Set it to listen on its network address instead of 127.0.0.1.",
      );
    }
    if (states.includes("no_address")) {
      return t(
        "Heya runs in a container and does not know its address in your home. Add it to Server addresses as “At home”.",
      );
    }
    if (own === "failed") {
      return t("This computer does not let Heya announce itself. Type the address on new devices.");
    }
    if (now.jellyfin === "failed") {
      return t(
        "Another program, such as Jellyfin, uses port 7359. So Jellyfin apps need the address of this server.",
      );
    }
    // The server hears nothing back, so it cannot tell whether anybody hears it.
    return now.contained && states.includes("on")
      ? t(
        "Heya runs in a container, and most container networks keep this search inside. If a device does not find the server, type its address there.",
      )
      : "";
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
              description={sentences(
                t(
                  "Heya apps on your home network show {name} by themselves. People still sign in with their account.",
                  { name: state.data()!.name },
                ),
                state.data()!.jellyfin === "on" ? t("Jellyfin apps find it as Heya.") : "",
              )}
              checked={state.data()!.enabled}
              change={choose}
            />
          </Group>
        )
        : null}
      {problem() ? <Notice id="discovery-local" tone="fair" text={problem()} /> : null}
    </View>
  );
}
