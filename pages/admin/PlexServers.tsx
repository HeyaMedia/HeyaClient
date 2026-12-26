// Settings › Import and export › Plex › Advanced: the Plex servers of this Heya server, for administrators.
import { signal, Text, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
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
import { Row } from "../settings/controls";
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
        t("Enter the address with http:// or https://, such as http://192.168.1.2:32400."),
      );
    }
    if (!called) return error.set(t("Give the server a name."));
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
  const title = before ? t("Change Plex server") : t("Add Plex server");
  return (
    <Modal form label={title} title={title} closeId="close-plex-server" close={p.close}>
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {t("Heya asks the address whether it is a Plex server before it saves it.")}
        </Text>
        <Field
          id="plex-server-name"
          label={t("Name")}
          placeholder={t("For example, Home")}
          value={name()}
          change={(v) => name.set(v)}
        />
        <Field
          id="plex-server-url"
          label={t("Address")}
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
            label={busy() ? t("Checking…") : t("Save")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** `changed` runs after a server came, went or got another address. */
export function PlexServers(p: { changed: () => void }) {
  const state = live(() => plexServers());
  const editing = signal<PlexServer | "new" | null>(null);
  const folders = signal<PlexServer | null>(null);
  const ask = confirmation();
  const remove = (s: PlexServer) =>
    ask.ask({
      title: t("Remove {name}", { name: s.name }),
      text: s.accounts
        ? plural(
          s.accounts,
          "Remove this Plex server? {n} account will be disconnected from it. Imported playlists stay, but no longer take changes from Plex.",
          "Remove this Plex server? {n} accounts will be disconnected from it. Imported playlists stay, but no longer take changes from Plex.",
        )
        : t(
          "Remove this Plex server? Imported playlists stay, but no longer take changes from Plex.",
        ),
      action: t("Remove"),
      run: async () => {
        await removePlexServer(s.id);
        await state.refresh();
        p.changed();
      },
    });
  return (
    <>
      <Pending live={state} id="plex-servers" what={t("Plex servers")} />
      {state.data()
        ? (
          <View>
            <Each of={state.data() ?? []} key={(s) => s.id}>
              {(s) => (
                <Row
                  id={"plex-server-" + s().id}
                  name={s().name}
                  description={plural(
                    s().accounts,
                    "{url}  ·  {n} account",
                    "{url}  ·  {n} accounts",
                    { url: s().url },
                  )}
                >
                  <View style={[row, { gap: 8 }]}>
                    <Button
                      small
                      id={"plex-server-folders-" + s().id}
                      label={t("Folders")}
                      about={s().name}
                      press={() => folders.set(untracked(s))}
                    />
                    <Button
                      small
                      id={"plex-server-edit-" + s().id}
                      label={t("Change")}
                      about={s().name}
                      press={() => editing.set(untracked(s))}
                    />
                    <Button
                      small
                      id={"plex-server-remove-" + s().id}
                      label={t("Remove")}
                      about={s().name}
                      press={() => remove(untracked(s))}
                    />
                  </View>
                </Row>
              )}
            </Each>
            <Row
              name={t("Add a server by its address")}
              description={t("A Plex server at home, or one with an https address.")}
            >
              <Button
                small
                id="plex-server-add"
                label={t("Add")}
                press={() => editing.set("new")}
              />
            </Row>
          </View>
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
            done={() => {
              void state.refresh();
              p.changed();
            }}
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
