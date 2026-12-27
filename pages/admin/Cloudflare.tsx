// Administration › Network: Heya keeps the records of a domain at Cloudflare.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../../i18n";
import { describe, failure } from "../../api/client";
import {
  type Cloudflare as Setting,
  type DomainAnswer,
  removeCloudflare,
  type SetCloudflare,
  setCloudflare,
} from "../../api/domain";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { Group, SwitchChoice } from "../settings/controls";
import { confirmation, Field, Notice, outcome } from "./parts";

const brand = "Cloudflare";
const TOKENS = "https://dash.cloudflare.com/profile/api-tokens";
/** The ports that Cloudflare passes on for https. */
const PASSED = [443, 2053, 2083, 2087, 2096, 8443];

/** What is wrong with what somebody typed. */
const wrongs: Record<string, string> = {
  token_refused: later("Cloudflare does not accept this token. Copy it again, or make a new one."),
  token_too_wide: later(
    "This token opens more than one domain. Make one that is only for the zone of your domain.",
  ),
  token_lost: later("Heya cannot read the stored token any more. Enter it again."),
  zone_not_found: later("The token opens no domain. Choose the zone of your domain for it."),
  other_zone: later("The token is for another domain."),
  invalid_home_address: later("Enter an address of your home network, such as 192.168.1.20."),
};
const troubles: Record<string, string> = {
  no_domain: later("Set your domain first."),
  cloudflare_unreachable: later("The server does not reach Cloudflare. Try again later."),
  cloudflare_failed: later("Cloudflare reported an error. Try again later."),
  address_unknown: later(
    "Heya does not know your public address yet, so the domain does not lead to your home. It tries again by itself.",
  ),
  name_taken: later("Your domain already leads somewhere else at Cloudflare."),
};
const ofAddress = "invalid_home_address";

export function Cloudflare(p: {
  setting: () => Setting | undefined;
  /** The port of the router that leads to the server. */
  port: () => number;
  answer: (next: DomainAnswer) => void;
}) {
  const say = outcome();
  const confirm = confirmation();
  const editing = signal(false);
  const more = signal(false);
  const busy = signal(false);
  const token = signal("");
  const home = signal<string | undefined>(undefined);
  const proxied = signal<boolean | undefined>(undefined);
  const wrong = signal("");
  const set = computed(() => !!p.setting());
  const address = () => home() ?? p.setting()?.home_address ?? "";
  const through = () => proxied() ?? p.setting()?.proxied ?? false;
  const wrongText = (own: boolean) =>
    (wrong() === ofAddress) === own ? said(wrongs[wrong()]) : undefined;

  function close() {
    editing.set(false);
    more.set(false);
    token.set("");
    home.set(undefined);
    proxied.set(undefined);
    wrong.set("");
  }
  async function send(options: Partial<SetCloudflare> = {}) {
    if (untracked(busy)) return;
    const typed = untracked(token).trim();
    const body: SetCloudflare = {
      ...(typed ? { token: typed } : {}),
      home_address: untracked(address).trim() || null,
      proxied: untracked(through),
      ...options,
    };
    busy.set(true);
    wrong.set("");
    say.clear();
    try {
      p.answer(await setCloudflare(body));
      close();
      say.say(t("Heya looks after your domain at Cloudflare now."));
    } catch (e) {
      const { code, detail } = failure(e);
      if (code === "name_taken") takeOver(options, String(detail.value ?? ""));
      else if (wrongs[code]) {
        // Also after "Try again", which has no field to show it at.
        editing.set(true);
        wrong.set(code);
      } else say.say(said(troubles[code]) ?? describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  function takeOver(options: Partial<SetCloudflare>, records: string) {
    confirm.ask({
      title: t("Replace what is at Cloudflare?"),
      text: records
        ? t("Your domain already leads somewhere else: {records}. Heya replaces that.", { records })
        : t("Your domain already leads somewhere else. Heya replaces that."),
      action: t("Replace it"),
      cancel: t("Cancel"),
      // What the form holds is still there, because it closes only after a success.
      run: () => send({ ...options, take_over: true }),
    });
  }
  function remove() {
    confirm.ask({
      title: t("Stop using Cloudflare?"),
      text: t(
        "Heya deletes the records that it made there, so your domain does not lead to your home any more. Other records stay.",
      ),
      action: t("Stop using it"),
      cancel: t("Cancel"),
      run: async () => p.answer(await removeCloudflare()),
    });
  }

  const form = () => (
    <View testID="cloudflare-form" style={{ gap: 14 }}>
      <Text style={type.meta}>
        {t(
          "Make a token at Cloudflare under My Profile › API Tokens. Give it Zone › Zone › Read and Zone › DNS › Edit, for the zone of your domain only.",
        )}
      </Text>
      <Field
        id="cloudflare-token"
        label={t("Token")}
        value={token()}
        change={(text) => {
          token.set(text);
          wrong.set("");
        }}
        masked
        autoComplete="off"
        hint={set()
          ? t("Leave this empty to keep the token that you gave.")
          : t("Heya stores it encrypted and never shows it again.")}
        error={wrongText(false)}
        disabled={busy()}
      />
      {more()
        ? (
          <View style={{ gap: 14 }}>
            <Field
              id="cloudflare-home"
              label={t("Address at home")}
              value={address()}
              change={(text) => {
                home.set(text);
                wrong.set("");
              }}
              placeholder="192.168.1.20"
              autoComplete="off"
              hint={t(
                "Gives your server a second name for home, which starts with “home.”. Some routers block such names.",
              )}
              error={wrongText(true)}
              disabled={busy()}
            />
            <Group>
              <SwitchChoice
                id="cloudflare-proxied"
                name={t("Send everything through Cloudflare")}
                description={t(
                  "Cloudflare's terms do not allow video through its free proxy. Your account can be limited. Leave this off for films and series.",
                )}
                checked={through()}
                change={(on) => proxied.set(on)}
              />
            </Group>
          </View>
        )
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          primary
          id="cloudflare-save"
          label={busy() ? t("Asking Cloudflare…") : t("Save")}
          disabled={busy() || (!set() && !token().trim())}
          press={() => void send()}
        />
        <Button
          quiet
          id="cloudflare-open"
          label={t("Open Cloudflare")}
          press={() => void openUrl(TOKENS)}
        />
        {more() ? null : (
          <Button
            quiet
            id="cloudflare-more"
            label={t("More")}
            press={() => more.set(true)}
          />
        )}
        <Button
          quiet
          id="cloudflare-cancel"
          label={t("Cancel")}
          disabled={busy()}
          press={close}
        />
      </View>
    </View>
  );
  const current = () => {
    const now = () => p.setting()!;
    return (
      <View testID="cloudflare-current" style={{ gap: 12 }}>
        <Text style={type.meta}>
          {now().address
            ? t("Cloudflare sends {zone} to {address}. Heya changes that when your address does.", {
              zone: now().zone,
              address: now().address!,
            })
            : t("Heya looks after {zone} at Cloudflare.", { zone: now().zone })}
        </Text>
        {now().home_name && now().home_address
          ? (
            <Text style={[type.meta, { userSelect: "text" }]}>
              {t("At home, {name} leads to {address}.", {
                name: now().home_name!,
                address: now().home_address!,
              })}
            </Text>
          )
          : null}
        {now().problem
          ? (
            <Notice
              id="cloudflare-problem"
              tone="poor"
              text={said(
                troubles[now().problem!] ?? wrongs[now().problem!] ?? troubles.cloudflare_failed,
              )!}
            />
          )
          : null}
        {now().problem && now().detail
          ? (
            <Text style={[type.meta, { fontSize: 12, userSelect: "text" }]}>
              {t("Cloudflare says: {detail}", { detail: now().detail! })}
            </Text>
          )
          : null}
        {now().proxied && !PASSED.includes(p.port())
          ? (
            <Notice
              id="cloudflare-port"
              tone="fair"
              text={t(
                "Cloudflare does not pass port {port} on. Choose 443, 2053, 2083, 2087, 2096 or 8443 as the port at your router.",
                { port: String(p.port()) },
              )}
            />
          )
          : null}
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          {now().problem
            ? (
              <Button
                id="cloudflare-again"
                label={busy() ? t("Asking Cloudflare…") : t("Try again now")}
                disabled={busy()}
                press={() => void send()}
              />
            )
            : null}
          <Button
            quiet
            id="cloudflare-change"
            label={t("Change")}
            about={brand}
            press={() => {
              more.set(true);
              editing.set(true);
            }}
          />
          <Button
            quiet
            id="cloudflare-remove"
            label={t("Stop using it")}
            about={brand}
            press={remove}
          />
        </View>
      </View>
    );
  };
  return (
    <View testID="cloudflare" style={{ gap: 12 }}>
      {confirm.view()}
      <Text style={[type.title, { fontSize: 14 }]}>{brand}</Text>
      {editing() ? form() : set() ? current() : (
        <>
          <Text style={type.meta}>
            {t(
              "Is your domain at Cloudflare? Then Heya can send it to your home and keep it right when your address changes. It also gets the certificate that way, without port 443.",
            )}
          </Text>
          <View style={row}>
            <Button
              id="cloudflare-add"
              label={t("Use Cloudflare")}
              press={() => {
                say.clear();
                editing.set(true);
              }}
            />
          </View>
        </>
      )}
      {say.view("cloudflare-outcome")}
    </View>
  );
}
