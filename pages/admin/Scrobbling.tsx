// Listening history elsewhere, in Settings › Server: the account connects its
// own ListenBrainz and Last.fm profiles, and the server sends the songs it completes there.
import { openUrl, signal, Text, untracked, View } from "nsh";
import { failure, type Schema } from "../../api/client";
import { type Live, live } from "../../api/live";
import {
  authorizeLastFm,
  connectLastFm,
  connectListenBrainz,
  disconnectService,
  importListens,
  listenImport,
  readLastFmKeys,
  removeLastFmKeys,
  scrobbling,
  sendAllLoves,
  sendLoves,
  type Service,
  setLastFmKeys,
} from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { count, when } from "./format";
import { confirmation, Field, Notice, Pending, Switch } from "./parts";

type Connection = NonNullable<
  Schema["Scrobbling"]["listenbrainz"] | Schema["Scrobbling"]["lastfm"]
>;
const names: Record<Service, string> = { listenbrainz: "ListenBrainz", lastfm: "Last.fm" };

export function connectionText(c: Connection, service: Service = "listenbrainz") {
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
          time and its MusicBrainz numbers. You can import earlier plays afterwards. Your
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
          From now on the server sends each song you finish. You can import earlier plays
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

/** The server's Last.fm application. Everyone's connections go through it. */
function LastFmKeys(p: { set: boolean; close: () => void; done: () => void }) {
  const key = signal("");
  const secret = signal("");
  const busy = signal(false);
  const error = signal("");
  async function run(work: () => Promise<unknown>, said: string) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await work();
      notify(said, { tone: "good" });
      p.done();
      p.close();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  function save() {
    const api_key = untracked(key).trim();
    const shared = untracked(secret).trim();
    if (!api_key || !shared) return error.set("Fill in both the API key and the shared secret.");
    void run(() => setLastFmKeys({ api_key, secret: shared }), "Last.fm is ready to connect.");
  }
  return (
    <Modal
      form
      label="Last.fm API account"
      title="Last.fm API account"
      closeId="close-lastfm-keys"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          Last.fm wants every server to have its own API account. It is free: create one on their
          site, then copy the API key and the shared secret here. The server stores both encrypted.
        </Text>
        <Field
          id="lastfm-key"
          label="API key"
          masked
          autoComplete="off"
          value={key()}
          change={(v) => key.set(v)}
        />
        <Field
          id="lastfm-secret"
          label="Shared secret"
          masked
          autoComplete="off"
          value={secret()}
          change={(v) => secret.set(v)}
          submit={save}
        />
        {error() ? <Notice id="lastfm-keys-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {p.set
            ? (
              <Button
                quiet
                id="lastfm-keys-remove"
                label="Remove"
                disabled={busy()}
                press={() => void run(removeLastFmKeys, "The Last.fm API account is removed.")}
              />
            )
            : null}
          <Button
            quiet
            label="Create an API account"
            press={() => void openUrl("https://www.last.fm/api/account/create")}
          />
          <Button
            id="lastfm-keys-save"
            primary
            label={busy() ? "Saving…" : "Save"}
            disabled={busy()}
            press={save}
          />
        </View>
      </View>
    </Modal>
  );
}

const importErrors: Record<string, string> = {
  token_refused: "The service refused the connection.",
  not_connected: "The service is not connected.",
  service_unavailable: "The service did not answer. Try again later.",
};
const plays = (n: number) => n.toLocaleString("en") + (n === 1 ? " play" : " plays");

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
        job.read ? "added " + plays(job.added) : "",
        job.unmatched ? number(job.unmatched) + " not in your libraries" : "",
        lost ? "The server does not answer." : "",
      ].filter(Boolean).join(" · ");
    }
    if (job.state === "failed") {
      return (importErrors[job.error ?? ""] ?? "The import stopped. Try again.") +
        (job.added ? " Added " + plays(job.added) + " before that." : "");
    }
    const here = job.already_here, other = job.unmatched;
    return [
      "Added " + plays(job.added),
      here ? number(here) + (here === 1 ? " was" : " were") + " here already" : "",
      other
        ? number(other) + (other === 1 ? " is of a song" : " are of songs") +
          " that you don't have here"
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
    <Row id={service + "-import"} name="Earlier plays" description={text()}>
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

const lovedSongs = (n: number) => n.toLocaleString("en") + (n === 1 ? " song" : " songs");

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
            ? lovedSongs(waiting) + (waiting === 1 ? " is" : " are") + " on the way to " + name
            : sent.skipped
            ? "Nothing to send"
            : "You have no loved songs yet",
          sent.skipped ? lovedSongs(sent.skipped) + " can't be identified there" : "",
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
      name="Songs you already love"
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

/** One service: its connection, and what the account may change about it. */
function ServiceRows(p: {
  service: Service;
  state: Live<Schema["Scrobbling"]>;
  connection: Connection | null;
  connect: () => void;
  ask: ReturnType<typeof confirmation>;
}) {
  const service = untracked(() => p.service);
  const name = names[service];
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
    <>
      <Row
        id={service}
        name={name}
        description={p.connection
          ? connectionText(p.connection, service)
          : "Adds the songs you finish to your " + name + " profile."}
      >
        {p.connection
          ? (
            <View style={[row, { gap: 8 }]}>
              {p.connection.refused
                ? (
                  <Button
                    small
                    id={service + "-again"}
                    label="Connect again"
                    press={p.connect}
                  />
                )
                : null}
              <Button small id={service + "-disconnect"} label="Disconnect" press={disconnect} />
            </View>
          )
          : <Button small id={service + "-connect"} label="Connect" press={p.connect} />}
      </Row>
      {p.connection
        ? (
          <Switch
            id={service + "-loves"}
            name="Send loved songs"
            description={"Loving a song here loves it on " + name + " too. Applies from now on."}
            on={p.connection.loves}
            change={(on) => void loves(on)}
          />
        )
        : null}
      {p.connection?.loves && !p.connection.refused ? <EarlierLoves service={service} /> : null}
      {p.connection && !p.connection.refused ? <ImportHistory service={service} /> : null}
    </>
  );
}

export function ScrobblingGroup() {
  const state = live(() => scrobbling());
  const connecting = signal<Service | "">("");
  const ask = confirmation();
  const close = () => connecting.set("");
  const done = (service: Service) => (now: Schema["Scrobbling"]) => {
    state.set(now);
    notify(names[service] + " is connected.", { tone: "good" });
  };
  const ready = () => !!state.data()?.lastfm_available;
  return (
    <>
      <Pending live={state} id="scrobbling" what="listening services" />
      {state.data()
        ? (
          <Group
            title="Listening history elsewhere"
            footer="Only you can see or change your connections."
          >
            <ServiceRows
              service="listenbrainz"
              state={state}
              connection={state.data()!.listenbrainz ?? null}
              connect={() => connecting.set("listenbrainz")}
              ask={ask}
            />
            {ready() || state.data()!.lastfm
              ? (
                <ServiceRows
                  service="lastfm"
                  state={state}
                  connection={state.data()!.lastfm ?? null}
                  connect={() => connecting.set("lastfm")}
                  ask={ask}
                />
              )
              : (
                <Row
                  id="lastfm"
                  name="Last.fm"
                  description="An administrator sets this up first, in Administration › Accounts."
                />
              )}
          </Group>
        )
        : null}
      {connecting() === "listenbrainz"
        ? <Connect close={close} done={done("listenbrainz")} />
        : null}
      {connecting() === "lastfm" ? <ConnectLastFm close={close} done={done("lastfm")} /> : null}
      {ask.view()}
    </>
  );
}

/** In Administration › Accounts: what the server needs before accounts can connect. */
export function ListeningServices() {
  const state = live(() => readLastFmKeys());
  const editing = signal(false);
  const ready = () => !!state.data()?.configured;
  return (
    <>
      <Pending live={state} id="lastfm-keys" what="listening services" />
      {state.data()
        ? (
          <Group
            title="Listening services"
            footer="Accounts connect their own profile in Settings."
          >
            <Row
              id="lastfm-keys"
              name="Last.fm API account"
              description={ready()
                ? "Set up. Every account can connect its Last.fm profile."
                : "Last.fm needs a free API key before anyone here can connect."}
            >
              <Button
                small
                id="lastfm-keys-edit"
                label={ready() ? "Change" : "Set up"}
                press={() => editing.set(true)}
              />
            </Row>
          </Group>
        )
        : null}
      {editing()
        ? (
          <LastFmKeys
            set={ready()}
            close={() => editing.set(false)}
            done={() => void state.refresh()}
          />
        )
        : null}
    </>
  );
}
