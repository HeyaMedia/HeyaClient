// Administration › Network: the certificate with which the server speaks https.
import { Picker, signal, Text, untracked, View } from "nsh";
import { later, said, t, tx } from "../../i18n";
import { fullDate } from "../../i18n/dates";
import { portOf } from "../../api/addresses";
import {
  type Certificate,
  covers,
  readCertificate,
  removeCertificate,
  setCertificate,
} from "../../api/certificate";
import { describe, exposed, failure, way } from "../../api/client";
import { live, onNews } from "../../api/live";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { stamp } from "./format";
import { confirmation, Field, Notice, outcome, Part, Pending } from "./parts";
import { AddAddress, addressList } from "./ServerAddresses";

const DAY = 86_400_000;
/** What to do about each problem that the server names. */
const problems: Record<string, string> = {
  invalid_certificate: later(
    "Heya cannot read this certificate, or it does not name an address. Choose the file whose first line has BEGIN CERTIFICATE.",
  ),
  invalid_key: later(
    "Heya cannot read this key. Choose the file whose first line has PRIVATE KEY.",
  ),
  key_encrypted: later("This key has a password. Save it without one, then add it again."),
  key_mismatch: later(
    "This key belongs to another certificate. Choose the two files that were made together.",
  ),
  certificate_expired: later("This certificate is too old. Get a new one, then add it here."),
  key_lost: later(
    "The server cannot open the key that it stored, because its data folder is another one. Add the certificate and its key again.",
  ),
  invalid_input: later("This text is too long. Choose only the certificate and its key."),
};
export const dayOf = (text: string) => {
  const at = new Date(stamp(text) ?? 0);
  return fullDate(at.getFullYear(), at.getMonth(), at.getDate());
};
/** "C=US, O=Let's Encrypt, CN=R11" names an organization, or else only a common name. */
const issuerOf = (text: string) =>
  /(?:^|, )O=([^,]+)/.exec(text)?.[1] ?? /(?:^|, )CN=([^,]+)/.exec(text)?.[1] ?? text;

export function OwnCertificate() {
  const say = outcome();
  const confirm = confirmation();
  const state = live(readCertificate, onNews);
  // Only here: the key goes nowhere but to the server, and away with this page.
  const chain = signal("");
  const key = signal("");
  const entering = signal(false);
  const busy = signal(false);
  const empty = () => {
    chain.set("");
    key.set("");
  };
  async function save() {
    if (untracked(busy)) return;
    busy.set(true);
    say.clear();
    try {
      state.set(await setCertificate(untracked(chain), untracked(key)));
      empty();
      entering.set(false);
      say.say(t("Heya uses the certificate now."));
    } catch (e) {
      const { code, status } = failure(e);
      // Without an answer nobody has seen them yet, so they can be sent again.
      if (status) empty();
      say.say(said(problems[code ?? ""]) ?? describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  async function choose(what: "chain" | "key") {
    const most = what === "chain" ? 200_000 : 20_000;
    say.clear();
    try {
      const [picked] = await Picker.pickFiles({
        maxSize: most,
        filters: [
          what === "chain"
            ? { name: t("Certificates"), extensions: ["pem", "crt", "cer"] }
            : { name: t("Keys"), extensions: ["key", "pem"] },
        ],
      });
      if (!picked) return;
      if (!picked.file) return say.say(said(problems.invalid_input)!, "poor");
      (what === "chain" ? chain : key).set(await picked.file.text());
    } catch {
      say.say(t("Could not read the file."), "poor");
    }
  }
  function remove() {
    confirm.ask({
      title: t("Remove the certificate?"),
      text: t(
        "Devices that reach Heya at an https:// address with this certificate lose the connection. Addresses with http:// keep working.",
      ),
      action: t("Remove"),
      cancel: t("Cancel"),
      run: async () => {
        state.set(await removeCertificate());
        entering.set(false);
        empty();
        say.say(t("Removed the certificate."));
      },
    });
  }
  const now = () => state.data()?.certificate ?? undefined;
  const problem = () => state.data()?.problem ?? undefined;
  const form = () => (
    <View style={{ gap: 16 }}>
      <Field
        id="certificate-chain"
        label={t("Certificate")}
        value={chain()}
        change={(text) => chain.set(text)}
        lines={5}
        autoComplete="off"
        placeholder="-----BEGIN CERTIFICATE-----"
        hint={t(
          "The certificate of the server comes first in this file. Those of its issuer follow.",
        )}
        disabled={busy()}
      />
      <View style={row}>
        <Button
          small
          id="certificate-chain-file"
          label={t("Choose a file")}
          about={t("Certificate")}
          disabled={busy()}
          press={() => void choose("chain")}
        />
      </View>
      <Field
        id="certificate-key"
        label={tx("the private key of a certificate", "Key")}
        value={key()}
        change={(text) => key.set(text)}
        lines={5}
        autoComplete="off"
        placeholder="-----BEGIN PRIVATE KEY-----"
        hint={t("Heya stores the key encrypted and never shows it again.")}
        disabled={busy()}
      />
      <View style={row}>
        <Button
          small
          id="certificate-key-file"
          label={t("Choose a file")}
          about={tx("the private key of a certificate", "Key")}
          disabled={busy()}
          press={() => void choose("key")}
        />
      </View>
      {exposed(way())
        ? (
          <Notice
            id="certificate-exposed"
            tone="fair"
            text={t(
              "You are connected over http, so others on the way can read the key. Send it only from your home network.",
            )}
          />
        )
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          primary
          id="certificate-save"
          label={busy() ? t("Saving…") : t("Use this certificate")}
          disabled={busy() || !chain().trim() || !key().trim()}
          press={() => void save()}
        />
        <Button
          quiet
          id="certificate-cancel"
          label={t("Cancel")}
          disabled={busy()}
          press={() => {
            empty();
            entering.set(false);
          }}
        />
      </View>
    </View>
  );
  const removal = () => (
    <Button
      quiet
      id="certificate-remove"
      label={t("Remove")}
      about={t("Certificate")}
      disabled={busy()}
      press={remove}
    />
  );
  return (
    <>
      {confirm.view()}
      {state.error()?.status === 404
        ? null
        : <Pending live={state} id="certificate" what={t("the certificate")} />}
      {say.view("certificate-outcome")}
      {state.data()
        ? (
          <Part id="certificate" title={t("Certificate")}>
            {problem()
              ? (
                <Notice
                  id="certificate-problem"
                  tone="poor"
                  text={said(problems[problem()!]) ??
                    t("The server cannot use its certificate. Add it again.")}
                  action={removal()}
                />
              )
              : null}
            {now() ? <Current certificate={now()!} /> : (
              <Text style={type.meta}>
                {t(
                  "With a certificate of your own, devices reach Heya over https, and nobody on the way can read what they send. Addresses with http:// keep working.",
                )}
              </Text>
            )}
            {entering() ? form() : (
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Button
                  id={now() ? "certificate-replace" : "certificate-add"}
                  label={now() ? t("Replace") : t("Add a certificate")}
                  about={now() ? t("Certificate") : undefined}
                  press={() => {
                    say.clear();
                    entering.set(true);
                  }}
                />
                {now() ? removal() : null}
              </View>
            )}
            {now() && !entering() ? <Offer names={now()!.names} /> : null}
          </Part>
        )
        : null}
    </>
  );
}

function Current(p: { certificate: Certificate }) {
  const left = () => (stamp(p.certificate.until) ?? 0) - Date.now();
  const until = () => ({ date: dayOf(p.certificate.until) });
  return (
    <View testID="certificate-current" style={{ gap: 6 }}>
      <Text style={[type.title, { fontSize: 14, userSelect: "text" }]}>
        {p.certificate.names.join(", ")}
      </Text>
      <Text style={type.meta}>
        {t("Issued by {issuer}", { issuer: issuerOf(p.certificate.issuer) })}
      </Text>
      <Text style={type.meta}>{t("Valid until {date}", until())}</Text>
      {left() < 14 * DAY
        ? (
          <Notice
            id="certificate-until"
            tone={left() < 0 ? "poor" : "fair"}
            text={left() < 0
              ? t(
                "The certificate ended on {date}, and devices refuse it. Heya does not renew it. Get a new one and replace it here.",
                until(),
              )
              : t(
                "The certificate ends on {date}. Heya does not renew it. Get a new one and replace it here before that day.",
                until(),
              )}
          />
        )
        : null}
    </View>
  );
}

/**
 * The https address of the certificate, for a list of addresses that has none yet. `port` is what
 * comes after the name when it is not the port of the server.
 */
export function Offer(p: { names: string[]; port?: string }) {
  const list = addressList();
  const all = () => [...list.state.data()?.own ?? [], ...list.state.data()?.found ?? []];
  const missing = () => !!list.state.data() && !all().some((a) => covers(p.names, a.url));
  const name = () => p.names.find((one) => !one.includes("*"));
  /** The server speaks https at the port of its http address. A proxy has a port of its own. */
  const port = () => {
    const plain = [...list.state.data()?.found ?? [], { url: way() }, ...all()]
      .find((a) => a.url.startsWith("http://"));
    return plain && portOf(plain.url);
  };
  const start = () => {
    const host = name();
    if (!host) return "";
    return "https://" + (host.includes(":") ? "[" + host + "]" : host) +
      (p.port ?? (port() ? ":" + port() : ""));
  };
  return (
    <>
      {list.say.view("addresses-outcome")}
      {missing()
        ? (
          <View testID="certificate-offer" style={{ gap: 12 }}>
            <Text style={type.body}>
              {name() ? t("Add the https address, so that devices can find it.") : t(
                "The certificate is for {name}. Type the address that you use, with its port.",
                {
                  name: p.names.join(", "),
                },
              )}
            </Text>
            <AddAddress list={list} start={start()} />
          </View>
        )
        : null}
    </>
  );
}
