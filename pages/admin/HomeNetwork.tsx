// Administration › Network: what counts as home, and which proxies the server believes.
import { computed, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { describe, failure } from "../../api/client";
import { live, onNews } from "../../api/live";
import { entries, privateAddress, readNetwork, setNetwork } from "../../api/network";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { when } from "./format";
import { confirmation, Field, Notice, outcome, Part, Pending } from "./parts";

const lines = (list: string[]) => list.join("\n");
type Side = "home" | "proxies";

export function HomeNetwork() {
  const say = outcome();
  const confirm = confirmation();
  const state = live(readNetwork, onNews);
  /** What somebody typed. Without it, the field follows the server. */
  const drafts = {
    home: signal<string | undefined>(undefined),
    proxies: signal<string | undefined>(undefined),
  };
  const busy = signal(false);
  const wrong = signal<{ side: Side; text: string } | undefined>(undefined);
  const shown = (side: Side) => drafts[side]() ?? lines(state.data()?.[side] ?? []);
  const dirty = computed(() => {
    const now = state.data();
    if (!now) return false;
    return (["home", "proxies"] as const).some((side) =>
      lines(entries(shown(side))) !== lines(now[side])
    );
  });
  const change = (side: Side) => (text: string) => {
    drafts[side].set(text);
    if (untracked(wrong)?.side === side) wrong.set(undefined);
  };
  const forget = () => {
    drafts.home.set(undefined);
    drafts.proxies.set(undefined);
    wrong.set(undefined);
  };
  async function save() {
    const now = untracked(state.data);
    if (!now || untracked(busy)) return;
    const lists = untracked(() => ({
      home: entries(shown("home")),
      proxies: entries(shown("proxies")),
    }));
    busy.set(true);
    wrong.set(undefined);
    say.clear();
    try {
      state.set(await setNetwork({ ...lists, revision: now.revision }));
      forget();
      say.say(t("Saved. It counts from the next request on."));
    } catch (e) {
      const { code, detail } = failure(e);
      const value = typeof detail.value === "string" ? detail.value : "";
      if (code === "invalid_network" && value) {
        wrong.set({
          side: lists.home.includes(value) ? "home" : "proxies",
          text: t("{value} is not an address or a network.", { value }),
        });
      } else if (code === "too_many") {
        say.say(t("A list can hold 64 entries at most."), "poor");
      } else say.say(describe(e), "poor");
      // The typed text stays, and counts for the newest state.
      if (code === "changed_meanwhile") await state.refresh();
    } finally {
      busy.set(false);
    }
  }
  const missing = () => state.error()?.status === 404;
  /** Where the server sees the person who looks at this page. */
  const you = () => {
    const { address, home, proxy } = state.data()!.you;
    const at = address || t("an unknown address");
    if (proxy) {
      return home
        ? t("The server sees you at home, at {address}, through the proxy {proxy}.", {
          address: at,
          proxy,
        })
        : t("The server sees you outside your home, at {address}, through the proxy {proxy}.", {
          address: at,
          proxy,
        });
    }
    return home
      ? t("The server sees you at home, at {address}.", { address: at })
      : t("The server sees you outside your home, at {address}.", { address: at });
  };
  const stranger = computed(() => {
    const sender = state.data()?.ignored_proxy;
    return sender && !entries(shown("proxies")).includes(sender.address) ? sender : undefined;
  });
  const near = () => privateAddress(stranger()!.address);
  function trust() {
    const { address } = untracked(stranger)!;
    confirm.ask({
      title: t("Trust {address}?", { address }),
      text: t(
        "Add it only if this is your reverse proxy. Heya then believes what it says about the address of every device. It counts after you press Save.",
      ),
      action: t("Add it"),
      cancel: t("Cancel"),
      run: () => {
        change("proxies")(lines([...entries(untracked(() => shown("proxies"))), address]));
        return Promise.resolve();
      },
    });
  }
  return (
    <>
      {confirm.view()}
      {missing() ? null : <Pending live={state} id="network" what={t("the network settings")} />}
      {say.view("network-result")}
      {state.data()
        ? (
          <Part id="home-network" title={t("At home or outside")}>
            <Text testID="network-you" style={type.body}>{you()}</Text>
            <Field
              id="network-home"
              label={t("Home networks")}
              value={shown("home")}
              change={change("home")}
              lines={4}
              autoComplete="off"
              placeholder={lines(state.data()!.home_usual)}
              hint={t(
                "One address or network per line, such as 192.168.1.0/24. Leave it empty for the usual ones.",
              )}
              error={wrong()?.side === "home" ? wrong()!.text : undefined}
            />
            <Field
              id="network-proxies"
              label={t("Trusted proxies")}
              value={shown("proxies")}
              change={change("proxies")}
              lines={3}
              autoComplete="off"
              hint={t(
                "Only for a reverse proxy in front of Heya, such as Caddy, nginx or Traefik. Heya then sees the real address of each device. Never enter an address that other people can use.",
              )}
              error={wrong()?.side === "proxies" ? wrong()!.text : undefined}
            />
            {stranger()
              ? (
                <Notice
                  id="network-stranger"
                  tone="fair"
                  text={near()
                    ? t(
                      "Requests with proxy headers came from {address}, last {at}. Heya does not trust it, so these devices count as outside. Is it your reverse proxy?",
                      { address: stranger()!.address, at: when(stranger()!.at) },
                    )
                    : t(
                      "Requests with proxy headers came from {address}, last {at}. If that is not your own proxy, do nothing.",
                      { address: stranger()!.address, at: when(stranger()!.at) },
                    )}
                  action={near()
                    ? (
                      <Button
                        small
                        id="network-trust"
                        label={t("Add it")}
                        about={stranger()!.address}
                        press={trust}
                      />
                    )
                    : undefined}
                />
              )
              : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Button
                id="network-save"
                primary
                label={busy() ? t("Saving…") : t("Save")}
                disabled={busy() || !dirty()}
                press={() => void save()}
              />
              {dirty()
                ? (
                  <Button
                    id="network-undo"
                    quiet
                    label={t("Undo changes")}
                    disabled={busy()}
                    press={forget}
                  />
                )
                : null}
            </View>
          </Part>
        )
        : null}
    </>
  );
}
