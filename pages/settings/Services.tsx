// Settings › Import and export: the services outside Heya that an account connects.
// Each service has a card with its own connection, state and results. Plex comes first.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import { later, number, plural, said, sentences, t } from "../../i18n";
import { failure, type Schema } from "../../api/client";
import { tellsOwnChanges } from "../../api/events";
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
import { when } from "../admin/format";
import { confirmation, Field, Notice, Panel, Pending } from "../admin/parts";
import { LastFmKeys } from "../admin/Scrobbling";
import { Group, Row, SwitchChoice } from "./controls";
import { ImportFile } from "./FileImport";
import { PlexPanel } from "./Plex";

type Connection = NonNullable<
  Schema["Scrobbling"]["listenbrainz"] | Schema["Scrobbling"]["lastfm"]
>;
const names: Record<Service, string> = { listenbrainz: "ListenBrainz", lastfm: "Last.fm" };

function connectionText(c: Connection, service: Service) {
  return [
    c.refused
      ? t("{names} no longer accepts the connection", { names: names[service] })
      : t("Connected as {user}", { user: c.user_name }),
    c.last_sent_at
      ? t("Last song sent {lastSentAt}", { lastSentAt: when(c.last_sent_at) })
      : t("No songs sent yet"),
    c.waiting ? plural(c.waiting, "{n} song waits", "{n} songs wait") : "",
  ].filter(Boolean).join("  ·  ");
}

function Connect(p: { close: () => void; done: (now: Schema["Scrobbling"]) => void }) {
  const token = signal("");
  const busy = signal(false);
  const error = signal("");
  async function save() {
    if (untracked(busy)) return;
    const value = untracked(token).trim();
    if (!value) return error.set(t("Paste your user token first."));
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
      label={t("Connect ListenBrainz")}
      title={t("Connect ListenBrainz")}
      closeId="close-listenbrainz"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {t(
            "Your user token is on your ListenBrainz settings page. The server stores it encrypted.",
          )}
        </Text>
        <Field
          id="listenbrainz-token"
          label={t("User token")}
          masked
          autoComplete="off"
          value={token()}
          change={(v) => token.set(v)}
          submit={() => void save()}
        />
        <Text style={type.meta}>
          {t(
            "From now on the server sends each song you finish: its title, artist, album, length, the time and its MusicBrainz numbers. You can import your listening history afterwards. Your ListenBrainz profile may be public.",
          )}
        </Text>
        {error() ? <Notice id="listenbrainz-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            quiet
            label={t("Open ListenBrainz")}
            press={() => void openUrl("https://listenbrainz.org/settings/")}
          />
          <Button
            id="listenbrainz-save"
            primary
            label={busy() ? t("Connecting…") : t("Connect")}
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
          ? t(
            "Last.fm has not allowed this server yet. Allow it on the page that opened, then try again.",
          )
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
    <Modal
      label={t("Connect Last.fm")}
      title={t("Connect Last.fm")}
      closeId="close-lastfm"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {asked()
            ? t(
              "Allow Heya on the Last.fm page that opened in your browser. Then come back and finish.",
            )
            : t(
              "Last.fm opens in your browser and asks whether this server may add to your profile.",
            )}
        </Text>
        <Text style={type.meta}>
          {t(
            "From now on the server sends each song you finish. You can import your listening history afterwards. Your Last.fm profile may be public.",
          )}
        </Text>
        {error() ? <Notice id="lastfm-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {asked()
            ? (
              <Button
                quiet
                label={t("Open the page again")}
                disabled={busy()}
                press={() => void ask()}
              />
            )
            : null}
          <Button
            id="lastfm-continue"
            primary
            label={busy() ? t("One moment…") : asked() ? t("I allowed it") : t("Open Last.fm")}
            disabled={busy()}
            press={() => void (untracked(asked) ? finish() : ask())}
          />
        </View>
      </View>
    </Modal>
  );
}

const importErrors: Record<string, string> = {
  token_refused: later("The service refused the connection."),
  not_connected: later("The service is not connected."),
  account_disabled: later("This account was turned off while the import ran."),
  interrupted: later("The import was interrupted several times and stopped. Start it again."),
  service_unavailable: later("The service did not answer. Try again later."),
};

function ImportHistory(p: { service: Service }) {
  const service = untracked(() => p.service);
  // A server that tells of own changes does so after each page of plays.
  const state = live(
    () => listenImport(service),
    () => running() ? (tellsOwnChanges() ? Infinity : 2000) : 0,
  );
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
        ? t("Could not read the import. {message}", { message: lost.message })
        : t("Adds what you played elsewhere, for the songs in your libraries.");
    }
    if (job.state === "running") {
      return [
        job.read
          ? (job.total
            ? t("Read {read} of {total}", { read: number(job.read), total: number(job.total) })
            : t("Read {read}", { read: number(job.read) }))
          : t("Starting…"),
        job.read ? plural(job.added, "added {n} play", "added {n} plays") : "",
        job.unmatched
          ? t("{unmatched} not in your libraries", { unmatched: number(job.unmatched) })
          : "",
        lost ? t("The server does not answer.") : "",
      ].filter(Boolean).join(" · ");
    }
    if (job.state === "failed") {
      return (said(importErrors[job.error ?? ""]) ?? t("The import stopped. Try again.")) +
        (job.added
          ? (" " + plural(job.added, "Added {n} play before that.", "Added {n} plays before that."))
          : "");
    }
    const here = job.already_here, other = job.unmatched;
    return [
      plural(job.added, "Added {n} play", "Added {n} plays"),
      here ? plural(here, "{n} was here already", "{n} were here already") : "",
      other
        ? plural(
          other,
          "{n} is of a song that you don't have here",
          "{n} are of songs that you don't have here",
        )
        : "",
      job.repeated
        ? plural(job.repeated, "{n} double report left out", "{n} double reports left out")
        : "",
      job.unreadable
        ? t("{unreadable} without a title, an artist or a readable time", {
          unreadable: number(job.unreadable),
        })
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
    <Row id={service + "-import"} name={t("Import listening history")} description={text()}>
      <Button
        small
        id={service + "-import-start"}
        label={running()
          ? t("Importing…")
          : now()?.state === "done"
          ? t("Import again")
          : t("Import")}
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
            ? plural(
              waiting,
              "{waiting} is on the way to {name}",
              "{waiting} are on the way to {name}",
              { waiting: plural(waiting, "{n} song", "{n} songs"), name },
            )
            : sent.skipped
            ? t("Nothing to send")
            : t("You have no loved songs yet"),
          sent.skipped
            ? plural(
              sent.skipped,
              "{n} song can't be identified there",
              "{n} songs can't be identified there",
            )
            : "",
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
      name={t("Send all loved songs")}
      description={result() ||
        sentences(
          t("Loves them on {name} too.", { name }),
          service === "listenbrainz" ? t("New plays wait until they are sent.") : "",
        )}
    >
      <Button
        small
        id={service + "-loved-send"}
        label={sending() ? t("Sending…") : t("Send")}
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
      title: t("Disconnect {name}", { name }),
      text: t(
        "Stop sending songs to {name} and forget the connection? Songs that still wait are not sent. What {name} already has stays there.",
        { name },
      ),
      action: t("Disconnect"),
      run: async () => {
        await disconnectService(service);
        await p.state.refresh();
        notify(t("{name} is disconnected.", { name }), { tone: "good" });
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
            name={t("Scrobbling")}
            description={connection()
              ? connectionText(connection()!, service)
              : t("Adds the songs you finish to your {name} profile.", { name })}
          >
            {connected()
              ? (
                <View style={[row, { gap: 8 }]}>
                  {refused()
                    ? (
                      <Button
                        small
                        id={service + "-again"}
                        label={t("Connect again")}
                        press={p.connect}
                      />
                    )
                    : null}
                  <Button
                    small
                    id={service + "-disconnect"}
                    label={t("Disconnect")}
                    press={disconnect}
                  />
                </View>
              )
              : <Button small id={service + "-connect"} label={t("Connect")} press={p.connect} />}
          </Row>
        )
        : (
          <Row
            id={service}
            name={t("Scrobbling")}
            description={p.setUp
              ? t("{name} needs a free API key before anyone here can connect.", { name })
              : t("An administrator sets this up first.")}
          >
            {p.setUp
              ? <Button small id={service + "-set-up"} label={t("Set up")} press={p.setUp} />
              : null}
          </Row>
        )}
      {connected()
        ? (
          <SwitchChoice
            id={service + "-loves"}
            name={t("Send newly loved songs")}
            description={t("Loving a song here loves it on {name} too. Applies from now on.", {
              name,
            })}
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
  const fromFile = signal(false);
  const ask = confirmation();
  const close = () => connecting.set("");
  const done = (service: Service) => (now: Schema["Scrobbling"]) => {
    state.set(now);
    notify(t("{names} is connected.", { names: names[service] }), { tone: "good" });
  };
  const loaded = computed(() => !!state.data());
  return (
    <Panel>
      <View style={{ maxWidth: 760, width: "100%", gap: 24 }}>
        <Group title={t("From a file")}>
          <Row
            id="file-import"
            name={t("Import playlists")}
            description={t(
              "From Spotify, YouTube Music or another player, with a file that you got there.",
            )}
          >
            <Button
              small
              id="file-import-open"
              label={t("Import…")}
              press={() => fromFile.set(true)}
            />
          </Row>
        </Group>
        {fromFile() ? <ImportFile close={() => fromFile.set(false)} /> : null}
        <PlexPanel />
        <Pending live={state} id="scrobbling" what={t("outside services")} />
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
                {t("Only you can see or change your connections.")}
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
