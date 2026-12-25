// In Administration › Users: what the server needs before accounts can connect Last.fm.
// Accounts connect their own profile in Settings › Import and export.
import { openUrl, signal, Text, untracked, View } from "nsh";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { readLastFmKeys, removeLastFmKeys, setLastFmKeys } from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { Field, Notice, Pending } from "./parts";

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
            footer="Accounts connect their own profile in Settings › Import and export."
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
