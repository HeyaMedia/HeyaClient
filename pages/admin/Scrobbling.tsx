// Listening history elsewhere, in Settings › Server: the account connects its
// own ListenBrainz profile, and the server sends the songs it completes there.
import { openUrl, signal, Text, untracked, View } from "nsh";
import { failure, type Schema } from "../../api/client";
import { live } from "../../api/live";
import { connectListenBrainz, disconnectListenBrainz, scrobbling } from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { count, when } from "./format";
import { confirmation, Field, Notice, Pending } from "./parts";

type Connection = NonNullable<Schema["Scrobbling"]["listenbrainz"]>;

export function connectionText(c: Connection) {
  return [
    c.refused ? "ListenBrainz no longer accepts the token" : "Connected as " + c.user_name,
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
          time and its MusicBrainz numbers. Earlier plays stay here. Your ListenBrainz profile may
          be public.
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

export function ScrobblingGroup() {
  const state = live(() => scrobbling());
  const connecting = signal(false);
  const ask = confirmation();
  const disconnect = () =>
    ask.ask({
      title: "Disconnect ListenBrainz",
      text:
        "Stop sending songs to ListenBrainz and forget the token? Songs that still wait are not sent. What ListenBrainz already has stays there.",
      action: "Disconnect",
      run: async () => {
        await disconnectListenBrainz();
        state.set({ listenbrainz: null });
        notify("ListenBrainz is disconnected.", { tone: "good" });
      },
    });
  const connection = () => state.data()?.listenbrainz;
  return (
    <>
      <Pending live={state} id="scrobbling" what="listening services" />
      {state.data()
        ? (
          <Group
            title="Listening history elsewhere"
            footer="Only you can see or change this connection."
          >
            <Row
              id="listenbrainz"
              name="ListenBrainz"
              description={connection()
                ? connectionText(connection()!)
                : "Adds the songs you finish to your ListenBrainz profile."}
            >
              {connection()
                ? (
                  <View style={[row, { gap: 8 }]}>
                    {connection()!.refused
                      ? (
                        <Button
                          small
                          id="listenbrainz-again"
                          label="New token"
                          press={() => connecting.set(true)}
                        />
                      )
                      : null}
                    <Button
                      small
                      id="listenbrainz-disconnect"
                      label="Disconnect"
                      press={disconnect}
                    />
                  </View>
                )
                : (
                  <Button
                    small
                    id="listenbrainz-connect"
                    label="Connect"
                    press={() => connecting.set(true)}
                  />
                )}
            </Row>
          </Group>
        )
        : null}
      {connecting()
        ? (
          <Connect
            close={() => connecting.set(false)}
            done={(now) => {
              state.set(now);
              notify("ListenBrainz is connected.", { tone: "good" });
            }}
          />
        )
        : null}
      {ask.view()}
    </>
  );
}
