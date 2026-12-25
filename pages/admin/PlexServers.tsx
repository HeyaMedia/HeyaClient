// Administration › Users: the Plex servers that accounts may bring playlists from.
import { signal, Text, untracked, View } from "nsh";
import {
  addPlexServer,
  changePlexServer,
  plexReason,
  type PlexServer,
  plexServers,
  removePlexServer,
} from "../../api/imports";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { plural } from "./format";
import { PlexFolders } from "./PlexFolders";
import { confirmation, Field, Notice, Pending } from "./parts";

function EditServer(p: { server?: PlexServer; close: () => void; done: () => void }) {
  const before = untracked(() => p.server);
  const url = signal(before?.url ?? "");
  const name = signal(before?.name ?? "");
  const busy = signal(false);
  const error = signal("");
  async function save() {
    if (untracked(busy)) return;
    const address = untracked(url).trim();
    const called = untracked(name).trim();
    if (!/^https?:\/\/[^/\s]+/.test(address)) {
      return error.set(
        "Enter the address with http:// or https://, such as http://192.168.1.2:32400.",
      );
    }
    if (!called) return error.set("Give the server a name.");
    busy.set(true);
    error.set("");
    try {
      await (before
        ? changePlexServer(before.id, address, called)
        : addPlexServer(address, called));
      p.done();
      p.close();
    } catch (e) {
      error.set(plexReason(e));
    } finally {
      busy.set(false);
    }
  }
  const title = before ? "Change Plex server" : "Add Plex server";
  return (
    <Modal form label={title} title={title} closeId="close-plex-server" close={p.close}>
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          Heya asks the address whether it is a Plex server before it saves it.
        </Text>
        <Field
          id="plex-server-name"
          label="Name"
          placeholder="For example, Home"
          value={name()}
          change={(v) => name.set(v)}
        />
        <Field
          id="plex-server-url"
          label="Address"
          placeholder="http://192.168.1.2:32400"
          autoComplete="url"
          value={url()}
          change={(v) => url.set(v)}
          submit={() => void save()}
        />
        {error() ? <Notice id="plex-server-error" tone="poor" text={error()} /> : null}
        <View style={[row, { justifyContent: "flex-end" }]}>
          <Button
            id="plex-server-save"
            primary
            label={busy() ? "Checking…" : "Save"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

export function PlexServers() {
  const state = live(() => plexServers());
  const editing = signal<PlexServer | "new" | null>(null);
  const folders = signal<PlexServer | null>(null);
  const ask = confirmation();
  const remove = (s: PlexServer) =>
    ask.ask({
      title: "Remove " + s.name,
      text: "Remove this Plex server? " +
        (s.accounts ? plural(s.accounts, "account") + " will be disconnected from it. " : "") +
        "Imported playlists stay, but no longer take changes from Plex.",
      action: "Remove",
      run: async () => {
        await removePlexServer(s.id);
        await state.refresh();
      },
    });
  return (
    <>
      <Pending live={state} id="plex-servers" what="Plex servers" />
      {state.data()
        ? (
          <Group
            title="Plex servers"
            footer="Accounts connect to one of these in Settings › Import and export."
          >
            <View>
              <Each of={state.data() ?? []} key={(s) => s.id}>
                {(s) => (
                  <Row
                    id={"plex-server-" + s().id}
                    name={s().name}
                    description={s().url + "  ·  " + plural(s().accounts, "account")}
                  >
                    <View style={[row, { gap: 8 }]}>
                      <Button
                        small
                        id={"plex-server-folders-" + s().id}
                        label="Folders"
                        about={s().name}
                        press={() => folders.set(untracked(s))}
                      />
                      <Button
                        small
                        id={"plex-server-edit-" + s().id}
                        label="Change"
                        about={s().name}
                        press={() => editing.set(untracked(s))}
                      />
                      <Button
                        small
                        id={"plex-server-remove-" + s().id}
                        label="Remove"
                        about={s().name}
                        press={() => remove(untracked(s))}
                      />
                    </View>
                  </Row>
                )}
              </Each>
              <Row
                name="Add a server"
                description="A Plex server at home, or one with an https address."
              >
                <Button
                  small
                  id="plex-server-add"
                  label="Add"
                  press={() => editing.set("new")}
                />
              </Row>
            </View>
          </Group>
        )
        : null}
      {editing()
        ? (
          <EditServer
            server={untracked(() => {
              const now = editing();
              return now && now !== "new" ? now : undefined;
            })}
            close={() => editing.set(null)}
            done={() => void state.refresh()}
          />
        )
        : null}
      {folders()
        ? <PlexFolders server={untracked(folders)!} close={() => folders.set(null)} />
        : null}
      {ask.view()}
    </>
  );
}
