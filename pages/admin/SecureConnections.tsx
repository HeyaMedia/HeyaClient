// Administration › Network: whether devices outside your home have to use https.
import { signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../../i18n";
import { describe, failure } from "../../api/client";
import { live, onNews } from "../../api/live";
import { readSecure, type Secure, setSecure } from "../../api/secure";
import { type } from "../../theme";
import { Choices, Notice, outcome, Part, Pending } from "./parts";

const about: Record<Secure, string> = {
  off: later("Heya works over http and https from everywhere."),
  preferred: later(
    "A browser outside your home moves to https when Server addresses has an https address with the same name. Everything else works as before.",
  ),
  required: later(
    "Outside your home, Heya only answers over https. Passwords and sign-ins are never sent unprotected.",
  ),
};
const refusals: Record<string, string> = {
  https_missing: later("Heya has no https yet. Add a domain or a certificate first."),
  you_use_http: later(
    "You are not at home and use http, so this would lock you out. Open Heya over https first.",
  ),
};

export function SecureConnections() {
  const say = outcome();
  const state = live(readSecure, onNews, () => "network-secure");
  const busy = signal(false);
  async function choose(secure: Secure) {
    if (untracked(busy) || untracked(state.data)?.secure === secure) return;
    busy.set(true);
    try {
      state.set(await setSecure(secure));
      say.say(t("Saved."));
    } catch (e) {
      say.say(said(refusals[failure(e).code]) ?? describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      {state.error()?.status === 404
        ? null
        : <Pending live={state} id="secure" what={t("the secure connections")} />}
      {state.data()
        ? (
          <Part id="secure-part" title={t("Secure connections")}>
            <Text style={type.meta}>
              {t("Choose what devices outside your home use. At home, http always works.")}
            </Text>
            <Choices
              id="secure"
              name={t("Secure connections")}
              items={[
                { id: "off", label: t("Not required") },
                { id: "preferred", label: t("Preferred") },
                { id: "required", label: t("Required") },
              ]}
              value={state.data()!.secure}
              choose={(id) => void choose(id as Secure)}
            />
            <Text testID="secure-about" style={type.meta}>{said(about[state.data()!.secure])}</Text>
            {state.data()!.secure === "required" && !state.data()!.possible
              ? (
                <Notice
                  id="secure-missing"
                  tone="poor"
                  text={t(
                    "Heya has no https any more, so nobody outside your home gets in. Add a certificate, or choose “Not required”.",
                  )}
                />
              )
              : null}
          </Part>
        )
        : null}
      {say.view("secure-outcome")}
    </View>
  );
}
