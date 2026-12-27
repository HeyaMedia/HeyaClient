// Administration › Network: a domain with a certificate that the server gets and renews by itself.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../../i18n";
import { fullDate } from "../../i18n/dates";
import { readCertificate } from "../../api/certificate";
import { describe, failure } from "../../api/client";
import {
  type Domain,
  domainOf,
  readDomain,
  removeDomain,
  setDomain,
  TERMS,
} from "../../api/domain";
import { live, onNews } from "../../api/live";
import { readRouter } from "../../api/router";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { Group, SwitchChoice } from "../settings/controls";
import { Offer } from "./Certificate";
import { Cloudflare } from "./Cloudflare";
import { DomainCheck } from "./DomainCheck";
import { stamp } from "./format";
import { confirmation, Field, Notice, outcome, Part, Pending } from "./parts";

/** What stands in the way, and what to do about it. */
const problems: Record<string, string> = {
  refused: later(
    "Let's Encrypt does not reach this server at {name}. The domain must lead to your home, and your router must send port 443 to this server.",
  ),
  too_many_orders: later(
    "Let's Encrypt gave out too many certificates for {name} lately. Heya tries again by itself later.",
  ),
  not_reached: later(
    "The server does not reach Let's Encrypt. Check its connection to the internet.",
  ),
  not_finished: later("Let's Encrypt did not finish in time. Heya tries again by itself."),
  failed: later("The certificate for {name} did not work out. Try again."),
};
const dayOf = (text: string) => {
  const at = new Date(stamp(text) ?? 0);
  return fullDate(at.getFullYear(), at.getMonth(), at.getDate());
};

export function OwnDomain() {
  const say = outcome();
  const confirm = confirmation();
  /** Until Let's Encrypt has answered, the page looks again by itself. */
  const waiting = signal(false);
  const state = live(
    async () => {
      const answer = await readDomain();
      const now = answer.domain;
      waiting.set(!!now && !now.ready && !now.problem);
      return answer;
    },
    () => waiting() ? 4000 : onNews(),
    () => "network-domain",
  );
  const own = live(readCertificate, onNews);
  const router = live(readRouter, onNews, () => "network-router");
  /** The port at the router. Only the certificate without Cloudflare needs 443. */
  const port = () => router.data()?.open?.port ?? router.data()?.outside_port ?? 443;
  const entering = signal(false);
  const name = signal("");
  const agreed = signal(false);
  const wrong = signal("");
  const busy = signal(false);
  const now = () => state.data()?.domain ?? undefined;

  async function order(domain: string) {
    if (untracked(busy)) return;
    busy.set(true);
    say.clear();
    wrong.set("");
    try {
      const answer = await setDomain(domain);
      state.set(answer);
      waiting.set(!!answer.domain && !answer.domain.ready && !answer.domain.problem);
      entering.set(false);
      name.set("");
      agreed.set(false);
    } catch (e) {
      if (failure(e).code === "invalid_domain") {
        entering.set(true);
        wrong.set(t("Enter a domain, such as heya.example.com."));
      } else if (failure(e).code === "other_zone") {
        entering.set(true);
        wrong.set(t("Your token for Cloudflare is for another domain."));
      } else say.say(describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  function remove(domain: Domain) {
    confirm.ask({
      title: t("Stop using {name}?", { name: domain.name }),
      text: t(
        "Devices that reach Heya at https://{name} lose the connection. Your domain itself stays as it is, and so do addresses with http://.",
        { name: domain.name },
      ),
      action: t("Stop using it"),
      cancel: t("Cancel"),
      run: async () => {
        state.set(await removeDomain());
        waiting.set(false);
      },
    });
  }

  const form = () => (
    <View style={{ gap: 14 }}>
      <Field
        id="domain-name"
        label={t("Your domain")}
        value={name()}
        change={(text) => {
          name.set(text);
          wrong.set("");
        }}
        placeholder="heya.example.com"
        autoComplete="url"
        hint={t(
          "The domain must lead to your home, and your router must send port 443 to this server.",
        )}
        error={wrong() || undefined}
        disabled={busy()}
      />
      <Group>
        <SwitchChoice
          id="domain-terms"
          name={t("I agree to the terms of Let's Encrypt")}
          description={t(
            "Let's Encrypt gives out certificates for free. It learns your domain, and lists it in public.",
          )}
          checked={agreed()}
          change={(on) => agreed.set(on)}
        />
      </Group>
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          primary
          id="domain-save"
          label={busy() ? t("Saving…") : t("Get a certificate")}
          disabled={busy() || !agreed() || !domainOf(name())}
          press={() => void order(domainOf(untracked(name)))}
        />
        <Button
          quiet
          id="domain-terms-open"
          label={t("Read the terms")}
          press={() => void openUrl(TERMS)}
        />
        <Button
          quiet
          id="domain-cancel"
          label={t("Cancel")}
          disabled={busy()}
          press={() => {
            entering.set(false);
            wrong.set("");
          }}
        />
      </View>
    </View>
  );
  const current = (domain: () => Domain) => (
    <View testID="domain-current" style={{ gap: 12 }}>
      <View style={{ gap: 6 }}>
        <Text style={[type.title, { fontSize: 14, userSelect: "text" }]}>{domain().name}</Text>
        <Text style={type.meta}>
          {domain().ready
            ? t("Devices reach Heya at https://{name}. Heya renews the certificate by itself.", {
              name: domain().name,
            })
            : domain().problem
            ? t("There is no certificate yet.")
            : t("Heya gets the certificate now. This takes a minute or two.")}
        </Text>
        {domain().next_at && (domain().ready || domain().problem)
          ? (
            <Text style={type.meta}>
              {domain().ready && !domain().problem
                ? t("Next renewal: {date}", { date: dayOf(domain().next_at!) })
                : t("Heya tries again on {date}.", { date: dayOf(domain().next_at!) })}
            </Text>
          )
          : null}
      </View>
      {state.data()?.left?.length
        ? (
          <Notice
            id="domain-left"
            tone="fair"
            text={t(
              "Heya could not delete these records at Cloudflare. Delete them there: {names}.",
              {
                names: state.data()!.left!.join(", "),
              },
            )}
          />
        )
        : null}
      {domain().problem
        ? (
          <Notice
            id="domain-problem"
            tone={domain().ready ? "fair" : "poor"}
            text={said(problems[domain().problem!] ?? problems.failed, { name: domain().name })!}
          />
        )
        : null}
      {domain().problem && domain().detail
        ? (
          <Text testID="domain-detail" style={[type.meta, { fontSize: 12, userSelect: "text" }]}>
            {t("Let's Encrypt says: {detail}", { detail: domain().detail! })}
          </Text>
        )
        : null}
      {own.data()?.certificate
        ? (
          <Notice
            id="domain-own"
            tone="fair"
            text={t(
              "Heya uses your own certificate below, not this one. Remove it there to use this domain.",
            )}
          />
        )
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        {domain().problem
          ? (
            <Button
              id="domain-again"
              label={t("Try again now")}
              disabled={busy()}
              press={() => void order(untracked(domain).name)}
            />
          )
          : null}
        <Button
          quiet
          id="domain-remove"
          label={t("Stop using it")}
          about={domain().name}
          disabled={busy()}
          press={() => remove(untracked(domain))}
        />
      </View>
      {domain().ready && state.data()?.cloudflare !== undefined
        ? (
          <DomainCheck
            name={() => domain().name}
            port={() => state.data()?.cloudflare ? port() : 443}
            proxied={() => !!state.data()?.cloudflare?.proxied}
          />
        )
        : null}
      {domain().ready
        ? (
          <Offer
            names={[domain().name]}
            port={state.data()?.cloudflare && port() !== 443 ? ":" + port() : ""}
          />
        )
        : null}
    </View>
  );
  /** Once somebody has a domain, and only with a server that can do it. */
  const cloudflare = computed(() => !!now() && state.data()?.cloudflare !== undefined);
  return (
    <View style={{ gap: 12 }}>
      {confirm.view()}
      {state.error()?.status === 404
        ? null
        : <Pending live={state} id="domain" what={t("the domain")} />}
      {say.view("domain-outcome")}
      {state.data()
        ? (
          <Part id="domain" title={t("Your own domain")}>
            {now() ? current(() => now()!) : entering() ? form() : (
              <>
                <Text style={type.meta}>
                  {t(
                    "Reach Heya from everywhere at your own domain over https. Heya gets the certificate for it and renews it by itself.",
                  )}
                </Text>
                <View style={row}>
                  <Button
                    id="domain-add"
                    label={t("Use your own domain")}
                    press={() => {
                      say.clear();
                      entering.set(true);
                    }}
                  />
                </View>
              </>
            )}
          </Part>
        )
        : null}
      {cloudflare()
        ? (
          <Cloudflare
            setting={() => state.data()?.cloudflare ?? undefined}
            port={port}
            answer={(next) => {
              state.set(next);
              const { domain } = next;
              waiting.set(!!domain && !domain.ready && !domain.problem);
            }}
          />
        )
        : null}
    </View>
  );
}
