// Administration › Network › Server addresses: where devices reach this server, and whether a
// port of the router leads to it.
import { computed, type JSX, signal, Text, untracked, View } from "nsh";
import { later, said, sentences, t, tx } from "../../i18n";
import {
  type Address,
  canTry,
  originOf,
  portOf,
  type Reach,
  readAddresses,
  setAddresses,
  tryPort,
} from "../../api/addresses";
import { describe, failure } from "../../api/client";
import { live, onNews } from "../../api/live";
import { privateAddress, readCasting, setCasting } from "../../api/network";
import { Button } from "../../components/Controls";
import { ink, row, type } from "../../theme";
import { CastDevices } from "./CastDevices";
import { Choices, Field, Freshness, narrow, Notice, outcome, Panel, Part, Pending } from "./parts";

type Place = Address["place"];
const places = () => [
  { id: "home", label: t("At home") },
  { id: "outside", label: t("Outside") },
];
/** An address of the home network can only be one for home. */
function usualPlace(text: string): Place {
  const host = originOf(text)?.replace(/^https?:\/\//, "").replace(/:\d+$/, "") ?? "";
  return privateAddress(host.replace(/^\[|\]$/g, "")) || /\.local$/.test(host) ? "home" : "outside";
}

function AddressRow(p: { address: () => Address; children?: JSX.Element }) {
  return (
    <View
      testID={"address-" + p.address().url}
      style={{
        flexDirection: narrow() ? "column" : "row",
        alignItems: narrow() ? "stretch" : "center",
        gap: 14,
        minHeight: 56,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <Text
        style={[type.title, {
          flex: narrow() ? undefined : 1,
          minWidth: 0,
          fontSize: 14,
          numberOfLines: 2,
          userSelect: "text",
        }]}
      >
        {p.address().url}
      </Text>
      {p.children}
    </View>
  );
}

/** The addresses of the server, and the way to change them. */
export function addressList() {
  const say = outcome();
  const state = live(readAddresses, onNews);
  const wrong = signal("");
  const busy = signal(false);
  const refused = (value: string) =>
    t("{value} is not an address. Write it like https://heya.example.com.", { value });

  /** Sends the whole list. Answers whether the server took it. */
  async function save(own: Address[], done: string) {
    const now = untracked(state.data);
    if (!now || untracked(busy)) return false;
    busy.set(true);
    say.clear();
    try {
      state.set(await setAddresses({ own, revision: now.revision }));
      say.say(done);
      return true;
    } catch (e) {
      const { code, detail } = failure(e);
      if (code === "invalid_address") {
        wrong.set(refused(typeof detail.value === "string" ? detail.value : own.at(-1)?.url ?? ""));
      } else if (code === "too_many") {
        say.say(t("The list can hold 32 addresses at most."), "poor");
      } else if (code === "changed_meanwhile") {
        say.say(
          t("Somebody else changed the addresses. Look at them, then make your change again."),
          "poor",
        );
        await state.refresh();
      } else say.say(describe(e), "poor");
      return false;
    } finally {
      busy.set(false);
    }
  }
  /** Answers whether the address is in the list now. */
  async function add(text: string, place: Place) {
    const now = untracked(state.data);
    if (!now || !text) return false;
    const url = originOf(text);
    if (!url) return wrong.set(refused(text)), false;
    if ([...now.own, ...now.found].some((a) => originOf(a.url) === url)) {
      return wrong.set(t("{url} is in the list already.", { url })), false;
    }
    return await save([...now.own, { url: text, place }], t("Added {url}.", { url }));
  }
  return { state, say, wrong, busy, save, add };
}

/** The field for one more address. `start` is there until somebody types. */
export function AddAddress(p: { list: ReturnType<typeof addressList>; start?: string }) {
  const { wrong, busy } = p.list;
  const draft = signal<string | undefined>(undefined);
  const typed = () => draft() ?? p.start ?? "";
  const place = signal<Place | undefined>(undefined);
  const chosen = () => place() ?? usualPlace(typed());
  async function add() {
    if (!await p.list.add(untracked(typed).trim(), untracked(chosen))) return;
    draft.set(undefined);
    place.set(undefined);
    wrong.set("");
  }
  return (
    <>
      <Field
        id="address-new"
        label={t("Add an address")}
        value={typed()}
        change={(text) => {
          draft.set(text);
          wrong.set("");
        }}
        submit={() => void add()}
        autoComplete="url"
        placeholder="https://heya.example.com"
        hint={t("The address that you type in the app, with http:// or https://.")}
        error={wrong() || undefined}
      />
      <View style={[row, { gap: 14, alignItems: "flex-end", flexWrap: "wrap" }]}>
        <Choices
          id="address-place"
          label={tx("where an address can be reached", "Works")}
          items={places()}
          value={chosen()}
          choose={(id) => place.set(id as Place)}
        />
        <Button
          primary
          id="address-add"
          icon="plus"
          label={busy() ? t("Saving…") : t("Add")}
          disabled={busy() || !typed().trim()}
          press={() => void add()}
        />
      </View>
    </>
  );
}

function Addresses() {
  const list = addressList();
  const { state, say, busy, save } = list;
  const own = () => state.data()?.own ?? [];
  const move = (address: Address, to: string) =>
    void save(
      own().map((a) => a.url === address.url ? { ...a, place: to as Place } : a),
      to === "home"
        ? t("{url} counts for your home only.", { url: address.url })
        : t("{url} counts for everywhere outside your home.", { url: address.url }),
    );
  return (
    <>
      <Pending live={state} id="addresses" what={t("the addresses")} />
      <Freshness live={state} id="addresses" />
      {say.view("addresses-outcome")}
      {state.data()
        ? (
          <Part id="addresses" title={t("Addresses")}>
            {state.data()!.container && !own().length
              ? (
                <Notice
                  id="addresses-container"
                  tone="fair"
                  text={t(
                    "The server runs in a container and cannot see its own address. Add the one that you type in the app.",
                  )}
                />
              )
              : null}
            <Text style={type.meta}>
              {t("Devices reach the server here. At home they use another address than outside.")}
            </Text>
            <View>
              <Each of={state.data()!.found} key={(a) => a.url}>
                {(address) => (
                  <AddressRow address={address}>
                    <Text style={type.meta}>
                      {address().place === "home"
                        ? t("At home, found by Heya")
                        : t("Outside, found by Heya")}
                    </Text>
                  </AddressRow>
                )}
              </Each>
              <Each of={own()} key={(a) => a.url}>
                {(address) => (
                  <AddressRow address={address}>
                    <Choices
                      id={"place-" + address().url}
                      name={t("Where {url} works", { url: address().url })}
                      items={places()}
                      value={address().place}
                      choose={(to) => {
                        if (to !== address().place) move(untracked(address), to);
                      }}
                    />
                    <Button
                      small
                      quiet
                      id={"remove-" + address().url}
                      label={t("Remove")}
                      about={address().url}
                      disabled={busy()}
                      press={() => {
                        const { url } = untracked(address);
                        void save(own().filter((a) => a.url !== url), t("Removed {url}.", { url }));
                      }}
                    />
                  </AddressRow>
                )}
              </Each>
            </View>
            <AddAddress list={list} />
          </Part>
        )
        : null}
      {state.data() ? <Casting /> : null}
      {state.data() ? <CastDevices /> : null}
      {state.data() ? <TryPort own={own} /> : null}
    </>
  );
}

/** Where a Chromecast fetches from, when the server's own choice does not work. */
function Casting() {
  const say = outcome();
  const state = live(readCasting, onNews);
  const typed = signal<string | undefined>(undefined);
  const text = () => typed() ?? state.data()?.address ?? "";
  const wrong = signal("");
  const busy = signal(false);
  async function save() {
    if (untracked(busy)) return;
    const address = untracked(text).trim();
    if (address && !originOf(address)) {
      return wrong.set(t("Write it like {example}.", { example: "http://192.168.1.2:3070" }));
    }
    busy.set(true);
    say.clear();
    try {
      await setCasting(address || null);
      state.set({ address: address || null });
      typed.set(undefined);
      say.say(address ? t("Saved.") : t("The server chooses the address again."));
    } catch (e) {
      if (failure(e).code === "invalid_address") {
        wrong.set(t("Write it like {example}.", { example: "http://192.168.1.2:3070" }));
      } else say.say(describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  // An older server does not have the setting.
  const known = computed(() => !!state.data());
  return (
    <>
      {known()
        ? (
          <Part id="casting" title="Chromecast">
            <Text style={type.meta}>
              {t(
                "A Chromecast fetches music and films from the server. Fill this in only when nothing plays there.",
              )}
            </Text>
            {say.view("casting-outcome")}
            <Field
              id="casting-address"
              label={t("Address for Chromecasts")}
              value={text()}
              change={(value) => {
                typed.set(value);
                wrong.set("");
              }}
              submit={() => void save()}
              autoComplete="url"
              placeholder={t("Chosen by the server")}
              hint={t(
                "Use an IP address. A Chromecast does not find a name that only your network knows.",
              )}
              error={wrong() || undefined}
              disabled={busy()}
            />
            <View style={row}>
              <Button
                id="casting-save"
                label={busy() ? t("Saving…") : t("Save")}
                disabled={busy() || typed() === undefined}
                press={() => void save()}
              />
            </View>
          </Part>
        )
        : null}
    </>
  );
}

export const refusals: Record<string, string> = {
  invalid_port: later("Only port 80, port 443 and ports from 1024 to 65535 can be tried."),
  check_running: later("Another check is running. Try again in a few seconds."),
  offline: later("The server has no connection to the internet."),
  too_many_requests: later("That were many checks at once. Try again in a minute."),
  check_unavailable: later("heya.media does not answer. Try again later."),
};
/** What a check found out, and whether that is good news. */
export function verdict(r: Reach, port: number): { text: string; tone: "good" | "fair" | "quiet" } {
  if (r.open == null) {
    return {
      text: sentences(
        t("Heya cannot tell from here."),
        port === 443 ? t("Port 443 speaks TLS, which this check does not.") : "",
      ),
      tone: "quiet",
    };
  }
  if (!r.open) return { text: t("Nothing answered at port {port}.", { port }), tone: "fair" };
  return r.same_address
    ? {
      text: t(
        "The router forwards port {port} to this server. It was tried from your own home, so nobody can say yet whether it works from elsewhere.",
        { port },
      ),
      tone: "good",
    }
    : { text: t("Port {port} leads to this server from outside.", { port }), tone: "good" };
}

function TryPort(p: { own: () => Address[] }) {
  const typed = signal<string | undefined>(undefined);
  const usual = computed(() => {
    const outside = p.own().find((a) => a.place === "outside");
    return String((outside && portOf(outside.url)) ?? "");
  });
  const text = () => typed() ?? usual();
  const busy = signal(false);
  const wrong = signal("");
  const found = signal<{ result: Reach; port: number } | undefined>(undefined);
  async function check() {
    if (untracked(busy)) return;
    const port = Number(untracked(text).trim());
    found.set(undefined);
    if (!canTry(port)) return wrong.set(said(refusals.invalid_port));
    wrong.set("");
    busy.set(true);
    try {
      found.set({ result: await tryPort(port), port });
    } catch (e) {
      wrong.set(said(refusals[failure(e).code ?? ""]) ?? describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Part id="try-port" title={t("From outside")}>
      <Text style={type.meta}>
        {t("Tries whether a port of your router leads to this server.")}
      </Text>
      <View style={{ maxWidth: 320 }}>
        <Field
          id="reach-port"
          label={t("Port at the router")}
          value={text()}
          change={(value) => {
            typed.set(value);
            wrong.set("");
          }}
          submit={() => void check()}
          autoComplete="off"
          placeholder="3070"
          error={wrong() || undefined}
          disabled={busy()}
        />
      </View>
      <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
        <Button
          id="reach-try"
          label={busy() ? t("Trying, up to 10 seconds…") : t("Try the port")}
          disabled={busy() || !text().trim()}
          press={() => void check()}
        />
        <Text style={[type.meta, { flex: 1, minWidth: 220 }]}>
          {t("heya.media learns your public address and the port, and stores neither.")}
        </Text>
      </View>
      <If when={found()}>
        {(f) => (
          <Notice
            id="reach-result"
            tone={verdict(f().result, f().port).tone}
            text={sentences(
              verdict(f().result, f().port).text,
              f().result.address
                ? t("Your public address is {address}.", { address: f().result.address! })
                : "",
            )}
          />
        )}
      </If>
    </Part>
  );
}

export function ServerAddressesPanel() {
  return (
    <Panel wide>
      <Addresses />
    </Panel>
  );
}
