// Passwords for music apps in Settings › Server. The server makes them and
// shows each one once. In the list of sign-ins an app is one more entry.
import { signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { failure, localOnly, server } from "../../api/client";
import { createAppPassword, type DeviceSession } from "../../api/sessions";
import type { Schema } from "../../api/client";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { copyText } from "../../components/Toast";
import { ink, rounding, row, slab, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { when } from "./format";
import { Field, Notice } from "./parts";

function refusal(e: unknown) {
  const f = failure(e);
  if (f.code === "name_taken") {
    return t("Another app has this name. Add the device, such as “iPhone”.");
  }
  if (f.code === "password_limit") return t("You have 20 passwords for apps. Remove one first.");
  if (f.code === "not_ready") return t("An administrator has not turned on Subsonic apps yet.");
  return f.message;
}

/** One thing to type into the app, with its own copy button. */
function Detail(p: { id: string; label: string; value: string; error: (text: string) => void }) {
  async function copy() {
    if (!await copyText(p.value, t("{label} copied.", { label: p.label }))) {
      p.error(t("The clipboard refused the text. Select it and copy it by hand."));
    }
  }
  return (
    <View
      style={[row, {
        gap: 12,
        paddingVertical: 10,
        paddingHorizontal: 14,
        ...rounding.button,
        backgroundColor: ink.surface,
        ...slab(),
        borderWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={type.meta}>{p.label}</Text>
        <Text testID={p.id} style={[type.body, { color: ink.text, userSelect: "text" }]}>
          {p.value}
        </Text>
      </View>
      <Button
        small
        id={p.id + "-copy"}
        label={t("Copy")}
        about={p.label}
        press={() => void copy()}
      />
    </View>
  );
}

/** `close` hears whether a password was made. The list behind the dialog changes only then. */
function Create(p: { close: (made: boolean) => void }) {
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  const made = signal<Schema["CreatedAppPassword"] | null>(null);
  const close = () => p.close(!!untracked(made));
  async function save() {
    if (untracked(busy)) return;
    const wanted = untracked(name).trim();
    if (!wanted) return error.set(t("Name the app and the device."));
    if (wanted.length > 80) return error.set(t("Use a name of up to 80 characters."));
    busy.set(true);
    error.set("");
    try {
      made.set(await createAppPassword(wanted));
    } catch (e) {
      error.set(refusal(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Password for a music app")}
      title={made() ? t("Sign in with the app") : t("Password for a music app")}
      closeId="close-app-password"
      close={close}
    >
      <View style={{ gap: 16 }}>
        {made()
          ? (
            <>
              <Text style={type.body}>
                {t("Type this into {name}. The password shows only now.", { name: made()!.name })}
              </Text>
              <View style={{ gap: 8 }}>
                {localOnly(server())
                  ? (
                    <Notice
                      id="app-server-local"
                      text={t(
                        "Your server address works only on this computer. On another device, use the address that opens Heya there.",
                      )}
                    />
                  )
                  : (
                    <Detail
                      id="app-server"
                      label={t("Server address")}
                      value={server()}
                      error={(text) => error.set(text)}
                    />
                  )}
                <Detail
                  id="app-username"
                  label={t("Username")}
                  value={made()!.username}
                  error={(text) => error.set(text)}
                />
                <Detail
                  id="app-secret"
                  label={t("Password")}
                  value={made()!.password}
                  error={(text) => error.set(text)}
                />
              </View>
            </>
          )
          : (
            <>
              <Field
                id="app-password-name"
                label={t("App and device")}
                value={name()}
                change={(v) => name.set(v)}
                placeholder={t("For example, Amperfy, iPhone")}
                submit={() => void save()}
              />
              <Text style={type.meta}>
                {t("Heya makes the password. The app never learns the password of your account.")}
              </Text>
            </>
          )}
        {error() ? <Notice id="app-password-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          {made() ? <Button id="app-password-done" primary label={t("Done")} press={close} /> : (
            <>
              <Button quiet label={t("Cancel")} press={close} />
              <Button
                id="app-password-save"
                primary
                label={busy() ? t("Creating…") : t("Create password")}
                disabled={busy()}
                press={() => void save()}
              />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

export function AppPasswords(p: {
  apps: DeviceSession[];
  /** Whether the server lets such apps in, so a new password would work. */
  open: boolean;
  changed: () => void;
  remove: (app: DeviceSession) => void;
}) {
  const making = signal(false);
  // A fragment here would make the condition around this part rebuild it with each change.
  return (
    <View>
      <Group
        title={t("Music apps")}
        note={p.apps.length ? String(p.apps.length) : undefined}
        footer={t(
          "For apps made for Subsonic. Each app gets its own password, so you can remove one without the others.",
        )}
      >
        <Each of={p.apps} key={(a) => a.id}>
          {(a) => (
            <Row
              id={"app-" + a().id}
              name={a().client_name?.trim() || t("Unnamed app")}
              description={t("Added {createdAt}  ·  Expires {expiresAt} unless you use it", {
                createdAt: when(a().created_at),
                expiresAt: when(a().expires_at),
              })}
            >
              <Button
                small
                id={"app-remove-" + a().id}
                label={t("Remove")}
                about={a().client_name ?? undefined}
                press={() => p.remove(untracked(a))}
              />
            </Row>
          )}
        </Each>
        {p.open
          ? (
            <Row
              name={p.apps.length ? t("Another app") : t("No apps yet")}
              description={t("Make a password, then type it into the app.")}
            >
              <Button
                small
                id="app-password-create"
                label={t("Add app")}
                press={() => making.set(true)}
              />
            </Row>
          )
          : null}
      </Group>
      {making()
        ? (
          <Create
            close={(made) => {
              making.set(false);
              if (made) p.changed();
            }}
          />
        )
        : null}
    </View>
  );
}
