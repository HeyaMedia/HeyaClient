// Settings › Import and export: the services outside Heya that an account connects.
// Each service has a card with its own connection, state and results. Plex comes first.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import { failure, type Schema } from "../../api/client";
import { type Live, live } from "../../api/live";
import { rights } from "../../api/rights";
import {
  authorizeLastFm,
  connectLastFm,
  connectListenBrainz,
  disconnectService,
  importListens,
  listenImport,
  scrobbling,
  sendAllLoves,
  sendLoves,
  type Service,
} from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { count, plural, when } from "../admin/format";
import { confirmation, Field, Notice, Panel, Pending } from "../admin/parts";
import { LastFmKeys } from "../admin/Scrobbling";
import { Group, Row, SwitchChoice } from "./controls";
import { PlexPanel } from "./Plex";

type Connection = NonNullable<
  Schema["Scrobbling"]["listenbrainz"] | Schema["Scrobbling"]["lastfm"]
>;
const names: Record<Service, string> = { listenbrainz: "ListenBrainz", lastfm: "Last.fm" };

function connectionText(c: Connection, service: Service) {
  return [
    c.refused
      ? names[service] + " no longer accepts the connection"
      : "Connected as " + c.user_name,
    c.last_sent_at ? "Last song sent " + when(c.last_sent_at) : "No songs sent yet",
    c.waiting ? count(c.waiting) + (c.waiting === 1 ? " song waits" : " songs wait") : "",
  ].filter(Boolean).join("  ·  ");
}

function Connect(p: { close: () => void; done: (now: Schema["Scrobbling"]) => void }) {
  const token = signal("");
  const busy = signal(false);
  const error = signal("");
  async function save() {
    if (untracked(busy)) return;
    const value = untracked(token).trim();
    if (!value) return error.set("Paste your user token first.");
    busy.set(true);
    error.set("");
    try {
      p.done(await connectListenBrainz(value));
      p.close();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Connect ListenBrainz"
      title="Connect ListenBrainz"
      closeId="close-listenbrainz"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          Your user token is on your ListenBrainz settings page. The server stores it encrypted.
        </Text>
        <Field
          id="listenbrainz-token"
          label="User token"
          masked
          autoComplete="off"
          value={token()}
          change={(v) => token.set(v)}
          submit={() => void save()}
        />
        <Text style={type.meta}>
          From now on the server sends each song you finish: its title, artist, album, length, the
          time and its MusicBrainz numbers. You can import your listening history afterwards. Your
          ListenBrainz profile may be public.
        </Text>
        {error() ? <Notice id="listenbrainz-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            quiet
            label="Open ListenBrainz"
            press={() => void openUrl("https://listenbrainz.org/settings/")}
          />
          <Button
            id="listenbrainz-save"
            primary
            label={busy() ? "Connecting…" : "Connect"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** Opens Last.fm in the browser, then finishes once the listener allowed the server there. */
function ConnectLastFm(p: { close: () => void; done: (now: Schema["Scrobbling"]) => void }) {
  const asked = signal<Schema["LastFmAuthorization"] | null>(null);
  const busy = signal(false);
  const error = signal("");
  async function run(work: () => Promise<void>) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await work();
    } catch (e) {
      const problem = failure(e);
      error.set(
        problem.code === "token_refused"
          ? "Last.fm has not allowed this server yet. Allow it on the page that opened, then try again."
          : problem.message,
      );
    } finally {
      busy.set(false);
    }
  }
  const ask = () =>
    run(async () => {
      const next = await authorizeLastFm();
      asked.set(next);
      await openUrl(next.url);
    });
  const finish = () =>
    run(async () => {
      p.done(await connectLastFm(untracked(asked)!.token));
      p.close();
    });
  return (
    <Modal label="Connect Last.fm" title="Connect Last.fm" closeId="close-lastfm" close={p.close}>
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {asked()
            ? "Allow Heya on the Last.fm page that opened in your browser. Then come back and finish."
            : "Last.fm opens in your browser and asks whether this server may add to your profile."}
        </Text>
        <Text style={type.meta}>
          From now on the server sends each song you finish. You can import your listening history
          afterwards. Your Last.fm profile may be public.
        </Text>
        {error() ? <Notice id="lastfm-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {asked()
            ? (
              <Button
                quiet
                label="Open the page again"
                disabled={busy()}
                press={() => void ask()}
              />
            )
            : null}
          <Button
            id="lastfm-continue"
            primary
            label={busy() ? "One moment…" : asked() ? "I allowed it" : "Open Last.fm"}
            disabled={busy()}
            press={() =>
              void (untracked(asked) ? finish() : ask())}
          />
        </View>
      </View>
    </Modal>
  );
}

const importErrors: Record<string, string> = {
  token_refused: "The service refused the connection.",
  not_connected: "The service is not connected.",
  account_disabled: "This account was turned off while the import ran.",
  interrupted: "The import was interrupted several times and stopped. Start it again.",
  service_unavailable: "The service did not answer. Try again later.",
};

function ImportHistory(p: { service: Service }) {
  const service = untracked(() => p.service);
  const state = live(() => listenImport(service), () => (running() ? 2000 : 0));
  const starting = signal(false);
  const now = () => state.data()?.import;
  function running(): boolean {
    return now()?.state === "running";
  }
  const text = () => {
    const job = now();
    const lost = state.error();
    if (!job) {
      return lost
        ? "Could not read the import. " + lost.message
        : "Adds what you played elsewhere, for the songs in your libraries.";
    }
    const number = (n: number) => n.toLocaleString("en");
    if (job.state === "running") {
      return [
        job.read
          ? "Read " + number(job.read) + (job.total ? " of " + number(job.total) : "")
          : "Starting…",
        job.read ? "added " + plural(job.added, "play") : "",
        job.unmatched ? number(job.unmatched) + " not in your libraries" : "",
        lost ? "The server does not answer." : "",
      ].filter(Boolean).join(" · ");
    }
    if (job.state === "failed") {
      return (importErrors[job.error ?? ""] ?? "The import stopped. Try again.") +
        (job.added ? " Added " + plural(job.added, "play") + " before that." : "");
    }
    const here = job.already_here, other = job.unmatched;
    return [
      "Added " + plural(job.added, "play"),
      here ? number(here) + (here === 1 ? " was" : " were") + " here already" : "",
      other
        ? number(other) + (other === 1 ? " is of a song" : " are of songs") +
          " that you don't have here"
        : "",
      job.repeated ? plural(job.repeated, "double report") + " left out" : "",
      job.unreadable
        ? number(job.unreadable) + " without a title, an artist or a readable time"
        : "",
    ].filter(Boolean).join(" · ");
  };
  async function start() {
    if (untracked(starting)) return;
    starting.set(true);
    try {
      await importListens(service);
      await state.refresh();
    } catch (e) {
      notify(failure(e).message, { tone: "poor" });
    } finally {
      starting.set(false);
    }
  }
  return (
    <Row id={service + "-import"} name="Import listening history" description={text()}>
      <Button
        small
        id={service + "-import-start"}
        label={running() ? "Importing…" : now()?.state === "done" ? "Import again" : "Import"}
        disabled={running() || starting()}
        press={() => void start()}
      />
    </Row>
  );
}

/** Sends the songs that were loved before the connection. */
function EarlierLoves(p: { service: Service }) {
  const service = untracked(() => p.service);
  const name = names[service];
  const sending = signal(false);
  const result = signal("");
  async function start() {
    if (untracked(sending)) return;
    sending.set(true);
    try {
      const sent = await sendAllLoves(service);
      const waiting = sent.queued + sent.already_waiting;
      result.set(
        [
          waiting
            ? plural(waiting, "song") + (waiting === 1 ? " is" : " are") + " on the way to " + name
            : sent.skipped
            ? "Nothing to send"
            : "You have no loved songs yet",
          sent.skipped ? plural(sent.skipped, "song") + " can't be identified there" : "",
        ].filter(Boolean).join(" · "),
      );
    } catch (e) {
      notify(failure(e).message, { tone: "poor" });
    } finally {
      sending.set(false);
    }
  }
  return (
    <Row
      id={service + "-loved"}
      name="Send all loved songs"
      description={result() ||
        "Loves them on " + name + " too." +
          (service === "listenbrainz" ? " New plays wait until they are sent." : "")}
    >
      <Button
        small
        id={service + "-loved-send"}
        label={sending() ? "Sending…" : "Send"}
        disabled={sending()}
        press={() => void start()}
      />
    </Row>
  );
}

/** One service's card: its connection, and what the account may do with it. */
function ServiceCard(p: {
  service: Service;
  state: Live<Schema["Scrobbling"]>;
  /** False while an administrator still has to set the service up. */
  ready: boolean;
  /** Set for an administrator, who can do that here. */
  setUp?: () => void;
  connect: () => void;
  ask: ReturnType<typeof confirmation>;
}) {
  const service = untracked(() => p.service);
  const name = names[service];
  const connection = () => p.state.data()?.[service] ?? null;
  // Booleans, so that a fresh answer keeps the rows and their results.
  const connected = computed(() => !!connection());
  const refused = computed(() => !!connection()?.refused);
  const loving = computed(() => !!connection()?.loves && !connection()?.refused);
  const usable = computed(() => connected() && !refused());
  const offered = computed(() => p.ready || connected());
  const disconnect = () =>
    p.ask.ask({
      title: "Disconnect " + name,
      text: "Stop sending songs to " + name +
        " and forget the connection? Songs that still wait are not sent. What " + name +
        " already has stays there.",
      action: "Disconnect",
      run: async () => {
        await disconnectService(service);
        await p.state.refresh();
        notify(name + " is disconnected.", { tone: "good" });
      },
    });
  const loves = async (on: boolean) => {
    try {
      await sendLoves(service, on);
      await p.state.refresh();
    } catch (e) {
      notify(failure(e).message, { tone: "poor" });
    }
  };
  return (
    <Group title={name}>
      {offered()
        ? (
          <Row
            id={service}
            name="Scrobbling"
            description={connection()
              ? connectionText(connection()!, service)
              : "Adds the songs you finish to your " + name + " profile."}
          >
            {connected()
              ? (
                <View style={[row, { gap: 8 }]}>
                  {refused()
                    ? (
                      <Button
                        small
                        id={service + "-again"}
                        label="Connect again"
                        press={p.connect}
                      />
                    )
                    : null}
                  <Button
                    small
                    id={service + "-disconnect"}
                    label="Disconnect"
                    press={disconnect}
                  />
                </View>
              )
              : <Button small id={service + "-connect"} label="Connect" press={p.connect} />}
          </Row>
        )
        : (
          <Row
            id={service}
            name="Scrobbling"
            description={p.setUp
              ? name + " needs a free API key before anyone here can connect."
              : "An administrator sets this up first."}
          >
            {p.setUp
              ? <Button small id={service + "-set-up"} label="Set up" press={p.setUp} />
              : null}
          </Row>
        )}
      {connected()
        ? (
          <SwitchChoice
            id={service + "-loves"}
            name="Send newly loved songs"
            description={"Loving a song here loves it on " + name + " too. Applies from now on."}
            checked={!!connection()?.loves}
            change={(on) => void loves(on)}
          />
        )
        : null}
      {loving() ? <EarlierLoves service={service} /> : null}
      {usable() ? <ImportHistory service={service} /> : null}
    </Group>
  );
}

export function ServicesPanel() {
  const state = live(() => scrobbling());
  const connecting = signal<Service | "keys" | "">("");
  const ask = confirmation();
  const close = () => connecting.set("");
  const done = (service: Service) => (now: Schema["Scrobbling"]) => {
    state.set(now);
    notify(names[service] + " is connected.", { tone: "good" });
  };
  const loaded = computed(() => !!state.data());
  return (
    <Panel>
      <View style={{ maxWidth: 760, width: "100%", gap: 24 }}>
        <PlexPanel />
        <Pending live={state} id="scrobbling" what="outside services" />
        {loaded()
          ? (
            <View style={{ gap: 24 }}>
              <ServiceCard
                service="listenbrainz"
                state={state}
                ready
                connect={() => connecting.set("listenbrainz")}
                ask={ask}
              />
              <ServiceCard
                service="lastfm"
                state={state}
                ready={!!state.data()?.lastfm_available}
                setUp={rights()?.admin ? () => connecting.set("keys") : undefined}
                connect={() => connecting.set("lastfm")}
                ask={ask}
              />
              <Text style={[type.meta, { lineHeight: 19, paddingHorizontal: 2 }]}>
                Only you can see or change your connections.
              </Text>
            </View>
          )
          : null}
      </View>
      {connecting() === "listenbrainz"
        ? <Connect close={close} done={done("listenbrainz")} />
        : null}
      {connecting() === "lastfm" ? <ConnectLastFm close={close} done={done("lastfm")} /> : null}
      {connecting() === "keys"
        ? <LastFmKeys set={false} close={close} done={() => void state.refresh()} />
        : null}
      {ask.view()}
    </Panel>
  );
}
