// In Administration › Metadata: what the server needs before accounts can connect Last.fm.
// Accounts connect their own profile in Settings › Import and export.
import { signal } from "nsh";
import { live } from "../../api/live";
import { readLastFmKeys, removeLastFmKeys, setLastFmKeys } from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Group, Row } from "../settings/controls";
import { SecretDialog } from "./SecretDialog";
import { Pending } from "./parts";

/** The server's Last.fm application. Everyone's connections go through it. */
export function LastFmKeys(p: { set: boolean; close: () => void; done: () => void }) {
  return (
    <SecretDialog
      id="lastfm-keys"
      label="Last.fm API account"
      title="Last.fm API account"
      about="Last.fm wants every server to have its own API account. It is free: create one on their site, then copy the API key and the shared secret here. The server stores both encrypted."
      fields={[
        { key: "api_key", id: "lastfm-key", label: "API key" },
        { key: "secret", id: "lastfm-secret", label: "Shared secret" },
      ]}
      missing="Fill in both the API key and the shared secret."
      save={setLastFmKeys}
      saved="Last.fm is ready to connect."
      remove={p.set ? removeLastFmKeys : undefined}
      removed="The Last.fm API account is removed."
      get={{ label: "Create an API account", url: "https://www.last.fm/api/account/create" }}
      close={p.close}
      done={p.done}
    />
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
