// Administration › Network: lets the server open a port at the router, for devices outside.
import { computed, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../../i18n";
import { canTry, tryPort } from "../../api/addresses";
import { describe, failure } from "../../api/client";
import { live, onNews } from "../../api/live";
import { readRouter, type RouterPort as Port, setRouter } from "../../api/router";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { Field, Notice, outcome, Part, Pending } from "./parts";
import { refusals, verdict } from "./ServerAddresses";

const steps: Record<Port["missing"][number], string> = {
  https: later("Get a certificate: use your own domain, or add your own certificate."),
  required: later("Set Secure connections to “Required”."),
  password: later(
    "Give every administrator a password that nobody guesses. One of them is still “admin” or the username.",
  ),
};
const byHand = later(
  "Open the port by hand in the settings of your router: send port {outside} to {inside}.",
);
const problems: Record<string, string> = {
  no_router: later(
    "Your router does not answer. Turn on UPnP, NAT-PMP or PCP in its settings, or open the port there by hand.",
  ),
  refused: later("Your router does not allow this. Open the port by hand in its settings."),
  taken: later(
    "Your router sends port {outside} to another device or service already. Choose another port.",
  ),
  only_forever: later(
    "Your router only opens ports that stay open forever, so Heya leaves it. Open the port by hand in its settings.",
  ),
  double_nat: later(
    "The port is open, but there is a second router before yours, or your internet provider shares one address among many homes. Devices outside do not get through. Ask your provider for a public address.",
  ),
  no_address: later(
    "Heya runs in a container and does not know its address in your home. Add it under “Where Heya is at home”.",
  ),
  only_here: later(
    "Other devices cannot reach this server. Set it to listen on its network address instead of 127.0.0.1.",
  ),
  offline: later("The server has no connection to the internet."),
};
const wrongs: Record<string, string> = {
  invalid_port: later("Use port 443, or one from 1024 to 65535."),
  invalid_address: later("Enter an address of your home network, such as 192.168.1.20."),
};

export function RouterPort() {
  const say = outcome();
  const check = outcome();
  /** The router needs some seconds. Until it has answered, the page looks again by itself. */
  const waiting = signal(false);
  /** Somebody mends what is missing on this same page. */
  const incomplete = signal(false);
  const state = live(
    async () => {
      const now = await readRouter();
      waiting.set(now.enabled && !now.open && !now.problem);
      incomplete.set(!!now.missing.length);
      return now;
    },
    () => waiting() ? 2000 : incomplete() ? 4000 : onNews(),
    () => "network-router",
  );
  const busy = signal(false);
  const trying = signal(false);
  const detailed = signal(false);
  const port = signal<string | undefined>(undefined);
  const address = signal<string | undefined>(undefined);
  const inside = signal<string | undefined>(undefined);
  const now = () => state.data()!;
  const enabled = computed(() => !!state.data()?.enabled);
  const ready = computed(() => !state.data()?.missing.length);
  const values = () => ({
    outside: port() ?? String(now().outside_port),
    address: address() ?? now().inside_address ?? "",
    inside: inside() ?? (now().inside_port ? String(now().inside_port) : ""),
  });
  /** Where the router has to send the connections, in the words of its settings. */
  const target = () => {
    const [ip, at] = (now().found ?? "").split(":");
    const to = values().address || ip;
    return to ? to + ":" + (values().inside || at || "3070") : "";
  };

  async function save(on: boolean) {
    if (untracked(busy)) return;
    const v = untracked(values);
    busy.set(true);
    say.clear();
    check.clear();
    try {
      const next = await setRouter({
        enabled: on,
        outside_port: Number(v.outside) || 0,
        inside_address: v.address.trim() || null,
        inside_port: v.inside.trim() ? Number(v.inside) || 0 : null,
      });
      state.set(next);
      waiting.set(next.enabled && !next.open && !next.problem);
      port.set(undefined);
      address.set(undefined);
      inside.set(undefined);
      if (!on) say.say(t("Heya leaves your router alone. A port that was open closes now."));
    } catch (e) {
      const { code } = failure(e);
      if (code === "not_ready") await state.refresh();
      else say.say(said(wrongs[code]) ?? describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  async function look() {
    const at = untracked(now).open?.port;
    if (!at || untracked(trying)) return;
    trying.set(true);
    check.clear();
    try {
      const found = verdict(await tryPort(at), at);
      check.say(found.text, found.tone);
    } catch (e) {
      check.say(said(refusals[failure(e).code]) ?? describe(e), "poor");
    } finally {
      trying.set(false);
    }
  }

  const details = () => (
    <View style={{ gap: 12 }}>
      <View style={[row, { gap: 14, alignItems: "flex-start", flexWrap: "wrap" }]}>
        <Field
          id="router-outside"
          label={t("Port outside")}
          value={values().outside}
          change={(text) => port.set(text)}
          hint={t("Port 443 needs no number in the address.")}
          disabled={busy()}
        />
        <Field
          id="router-address"
          label={t("Where Heya is at home")}
          value={values().address}
          change={(text) => address.set(text)}
          placeholder={now().found?.split(":")[0] ?? "192.168.1.20"}
          hint={t("Leave this empty, unless Heya runs in a container or behind a proxy.")}
          disabled={busy()}
        />
        <Field
          id="router-inside"
          label={t("Port at home")}
          value={values().inside}
          change={(text) => inside.set(text)}
          placeholder={now().found?.split(":")[1] ?? "3070"}
          disabled={busy()}
        />
      </View>
    </View>
  );
  const status = () => {
    const { open, problem } = now();
    if (!open) return problem ? "" : t("Heya asks your router now. This takes a few seconds.");
    return open.address && problem !== "double_nat"
      ? t("Your router sends port {port} of {address} to Heya.", {
        port: String(open.port),
        address: open.address,
      })
      : t("Your router sends port {port} to Heya.", { port: String(open.port) });
  };

  return (
    <View style={{ gap: 12 }}>
      {state.error()?.status === 404
        ? null
        : <Pending live={state} id="router" what={t("the port at your router")} />}
      {state.data()
        ? (
          <Part id="router" title={t("Reach this server from outside")}>
            <Text style={type.meta}>
              {t(
                "Heya can ask your router to let devices outside your home in. It asks again every hour while this is on, so nothing stays open without Heya.",
              )}
            </Text>
            {ready() ? null : (
              <View testID="router-missing" style={{ gap: 6 }}>
                <Text style={type.body}>
                  {enabled()
                    ? t("Heya closed the port, because something is missing:")
                    : t("Before that:")}
                </Text>
                <Each of={now().missing} key={(one) => one}>
                  {(one) => <Text style={type.meta}>{"•  " + said(steps[one()])}</Text>}
                </Each>
              </View>
            )}
            {enabled() && ready() && status()
              ? <Text testID="router-status" style={type.body}>{status()}</Text>
              : null}
            {enabled() && ready() && now().problem
              ? (
                <Notice
                  id="router-problem"
                  tone="poor"
                  text={said(problems[now().problem!] ?? problems.refused, {
                    outside: String(now().outside_port),
                  })!}
                />
              )
              : null}
            {enabled() && ready() && now().problem && now().problem !== "double_nat" && target()
              ? (
                <Text testID="router-by-hand" style={[type.meta, { userSelect: "text" }]}>
                  {said(byHand, { outside: values().outside, inside: target() })}
                </Text>
              )
              : null}
            {!enabled() && now().contained
              ? (
                <Text style={type.meta}>
                  {t(
                    "Heya runs in a container, and most container networks keep this question inside. If it does not work, open the port by hand in the settings of your router.",
                  )}
                </Text>
              )
              : null}
            {detailed() ? details() : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              {enabled()
                ? (
                  <Button
                    id="router-off"
                    label={now().open ? t("Close the port") : t("Stop trying")}
                    disabled={busy()}
                    press={() => void save(false)}
                  />
                )
                : null}
              {!enabled() || detailed() || now().problem
                ? (
                  <Button
                    primary={!enabled()}
                    id="router-on"
                    label={busy()
                      ? t("Saving…")
                      : enabled()
                      ? t("Try again")
                      : t("Open port {port}", { port: values().outside })}
                    disabled={busy() || !ready()}
                    press={() => void save(true)}
                  />
                )
                : null}
              {enabled() && now().open && canTry(now().open!.port)
                ? (
                  <Button
                    quiet
                    id="router-check"
                    label={trying() ? t("Checking…") : t("Check from outside")}
                    disabled={trying()}
                    press={() => void look()}
                  />
                )
                : null}
              <Button
                quiet
                id="router-details"
                label={detailed() ? t("Hide port and address") : t("Change port and address")}
                press={() => detailed.set(!untracked(detailed))}
              />
            </View>
            {check.view("router-check-outcome")}
          </Part>
        )
        : null}
      {say.view("router-outcome")}
    </View>
  );
}
