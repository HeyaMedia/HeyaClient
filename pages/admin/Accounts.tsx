// Administration › Users: users with role, state, library grants and
// sessions; new standard accounts; role, state, password and grant changes;
// and every unexpired sign-in with a revoke action.
import { computed, signal, Text, untracked, View } from "nsh";
import { t, tx } from "../../i18n";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { copyText } from "../../components/Toast";
import * as admin from "../../api/admin";
import { describe, failure, renamed } from "../../api/client";
import { live, onNews } from "../../api/live";
import type { User } from "../../api/types";
import {
  Badge,
  confirmation,
  Field,
  Freshness,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  SettingsTiles,
  Table,
  Tabs,
} from "./parts";
import { DeviceAbilities } from "./DeviceAbilities";
import { accessText, EditUser, limitsText, unlimited, usualRights } from "./EditUser";
import { count, span, when } from "./format";

/** Hours keep counting past a day, so accounts compare at a glance. */
const playedTime = (ms: number) =>
  ms < 3_600_000 ? span(ms / 1000) : t("{n} h", { n: count(Math.round(ms / 3_600_000)) });

export function passwordError(value: string) {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes === 0) return t("Enter a password.");
  if (bytes > 1024) return t("Password is too long. Use at most 1024 UTF-8 bytes.");
  return "";
}

/** A password to read out or paste: 100 bits, without letters that look alike. */
export function newPassword() {
  const letters = "abcdefghijkmnpqrstuvwxyz23456789";
  const picks = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => letters[b % 32]);
  return [0, 5, 10, 15].map((at) => picks.slice(at, at + 5).join("")).join("-");
}

function SuggestPassword(p: { choose: (password: string) => void }) {
  return (
    <View style={{ alignSelf: "flex-start" }}>
      <Button
        small
        id="suggest-password"
        label={t("Generate and copy a password")}
        press={() => {
          const password = newPassword();
          p.choose(password);
          void copyText(password, t("Copied the new password."), t("Could not copy the password."));
        }}
      />
    </View>
  );
}

function CreateUser(
  p: { close: () => void; created: (user: User | undefined, name: string) => void },
) {
  const name = signal("");
  const password = signal("");
  const busy = signal(false);
  const error = signal("");
  async function create() {
    const n = untracked(name).trim();
    if (!n) return error.set(t("Enter a username."));
    const problem = passwordError(untracked(password));
    if (problem) return error.set(problem);
    busy.set(true);
    error.set("");
    try {
      const { id } = await admin.createUser(n, untracked(password));
      password.set("");
      p.created({
        id,
        username: n,
        two_step: false,
        admin: false,
        enabled: true,
        library_ids: [],
        all_libraries: false,
        sessions: 0,
        played_ms_30d: 0,
        streaming: unlimited,
        outside: {},
        permissions: usualRights,
        age: {},
      }, n);
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "conflict"
          ? t("The username “{value}” is taken (HTTP 409).", { value: n })
          : f.kind === "invalid"
          ? t(
            "The server did not accept this username or password (HTTP 400). Check the username for invalid characters.",
          )
          : f.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Create account")}
      title={t("Create account")}
      eyebrow={t("Standard account")}
      closeId="close-create-user"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="new-username"
          label={t("Username")}
          value={name()}
          change={(v) => name.set(v)}
          autoComplete="off"
        />
        <Field
          id="new-password"
          label={t("Password")}
          value={password()}
          change={(v) => password.set(v)}
          masked
          autoComplete="new-password"
          hint={t("A long phrase is harder to guess than a short, complicated word.")}
          submit={() => void create()}
        />
        <SuggestPassword choose={password.set} />
        <Text style={type.meta}>{t("You choose its libraries in the next step.")}</Text>
        {error() ? <Notice id="create-user-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="create-user-save"
            primary
            icon="plus"
            label={busy() ? t("Creating…") : t("Create account")}
            disabled={busy()}
            press={() => void create()}
          />
        </View>
      </View>
    </Modal>
  );
}

function ResetPassword(p: { user: User; close: () => void; done: (text: string) => void }) {
  const password = signal("");
  const busy = signal(false);
  const error = signal("");
  async function save() {
    const problem = passwordError(untracked(password));
    if (problem) return error.set(problem);
    busy.set(true);
    error.set("");
    try {
      await admin.changeUser(p.user.id, { password: untracked(password) });
      password.set("");
      p.done(
        t("The password of {username} is reset. The account is signed out on every device.", {
          username: p.user.username,
        }),
      );
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Reset password of {username}", { username: p.user.username })}
      title={p.user.username}
      eyebrow={t("Reset password")}
      closeId="close-reset"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="reset-password"
          label={t("New password")}
          value={password()}
          change={(v) => password.set(v)}
          masked
          autoComplete="new-password"
          hint={t("A long phrase is harder to guess than a short, complicated word.")}
          submit={() => void save()}
        />
        <SuggestPassword choose={password.set} />
        <Notice
          tone="fair"
          text={t("Resetting the password signs {username} out on every device.", {
            username: p.user.username,
          })}
        />
        {error() ? <Notice id="reset-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="reset-save"
            primary
            label={busy() ? t("Saving…") : t("Reset password")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

function RenameUser(p: { user: User; close: () => void; done: (name: string) => void }) {
  const name = signal(p.user.username);
  const busy = signal(false);
  const error = signal("");
  async function save() {
    const next = untracked(name).trim();
    if (!next) return error.set(t("Enter a username."));
    busy.set(true);
    error.set("");
    try {
      await admin.changeUser(p.user.id, { username: next });
      p.done(next);
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Change username")}
      title={p.user.username}
      eyebrow={t("Change username")}
      closeId="close-rename"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="rename-username"
          label={t("New username")}
          value={name()}
          change={(v) => name.set(v)}
          autoComplete="off"
          submit={() => void save()}
        />
        <Text style={type.meta}>
          {t("Signed-in devices stay signed in. The next sign-in needs the new name.")}
        </Text>
        {error() ? <Notice id="rename-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="rename-save"
            primary
            label={busy() ? t("Saving…") : t("Change username")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

export function AccountsPanel() {
  const say = outcome();
  const confirm = confirmation();
  const users = live(admin.users, onNews);
  const sessions = live(admin.sessions, () => 60_000);
  const libraries = live(admin.libraries);
  const tab = signal("accounts");
  const device = signal<Awaited<ReturnType<typeof admin.sessions>>[number] | null>(null);
  const dialog = signal<{ kind: "create" | "password" | "name" | "edit"; user?: User } | null>(
    null,
  );
  // The session list marks the one this app uses. The server refuses to
  // disable or demote that account, so its window says why.
  const self = computed(() => sessions.data()?.find((s) => s.current)?.user_id);
  const refresh = () => {
    void users.refresh();
    void sessions.refresh();
  };
  const remove = (u: User) =>
    confirm.ask({
      title: t("Delete {username}?", { username: u.username }),
      text: t(
        "This removes the account for good, with its watch progress, history and lists. It signs out on every device. Your media files stay where they are.",
      ),
      action: t("Delete account"),
      run: async () => {
        await admin.deleteUser(u.id);
        say.say(t("Deleted the account for {username}.", { username: u.username }));
        refresh();
      },
    });
  const totals = () => {
    const userList = users.data() ?? [];
    const sessionList = sessions.data() ?? [];
    const disabledCount = userList.filter((u) => !u.enabled).length;
    return [
      { label: t("Accounts"), value: count(userList.length) },
      { label: t("Administrators"), value: count(userList.filter((u) => u.admin).length) },
      {
        label: t("Disabled"),
        value: count(disabledCount),
        color: disabledCount ? ink.poor : undefined,
      },
      { label: t("Signed-in devices"), value: count(sessionList.length) },
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <Panel wide gap={20}>
        <Tabs
          pages={[
            { id: "users-tab-accounts", key: "accounts", name: t("Accounts") },
            {
              id: "users-tab-devices",
              key: "devices",
              name: t("Signed-in devices"),
              count: sessions.data()?.length,
            },
          ]}
          active={tab()}
          open={(id) => {
            tab.set(id);
            // A device can sign in while the accounts table is open.
            if (id === "devices") void sessions.refresh();
          }}
        />
        <SettingsTiles inside cells={totals()} />
      </Panel>
      <Panel wide>
        {say.view("accounts-outcome")}
        {tab() === "accounts"
          ? (
            <Part
              id="users"
              title={t("Accounts")}
              note={users.data() ? count(users.data()!.length) : undefined}
              extra={
                <Button
                  small
                  primary
                  id="create-user"
                  icon="plus"
                  label={t("Create account")}
                  press={() => dialog.set({ kind: "create" })}
                />
              }
            >
              <Pending live={users} id="users" what={t("accounts")} />
              <Freshness live={users} id="users" />
              {users.data()
                ? (
                  <Table
                    id="user-table"
                    rows={users.data()!}
                    keyOf={(u) => u.id}
                    empty={t("No accounts yet. Create an account to get started.")}
                    emptyAction={
                      <Button
                        small
                        primary
                        icon="plus"
                        label={t("Create account")}
                        press={() => dialog.set({ kind: "create" })}
                      />
                    }
                    actionsWidth={110}
                    columns={[
                      {
                        label: t("Account"),
                        flex: 2,
                        // Only what sets an account apart gets a badge.
                        cell: (u) => (
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Text style={[type.title, { fontSize: 14 }]}>{u.username}</Text>
                            {u.admin
                              ? (
                                <Badge
                                  id={"role-" + u.username}
                                  label={t("Administrator")}
                                  tone="accent"
                                />
                              )
                              : null}
                            {u.enabled ? null : (
                              <Badge
                                id={"state-" + u.username}
                                label={t("Disabled")}
                                tone="poor"
                              />
                            )}
                            {u.id === self() ? <Badge label={t("This app")} tone="quiet" /> : null}
                          </View>
                        ),
                      },
                      {
                        label: t("Libraries"),
                        flex: 1.2,
                        text: (u) =>
                          accessText(u, libraries.data()?.length ?? u.library_ids.length),
                      },
                      {
                        label: tx("playback from the server, with its limits", "Streaming"),
                        flex: 1.1,
                        text: (u) => limitsText(u.streaming),
                      },
                      {
                        label: t("Last played"),
                        flex: 1,
                        text: (u) => u.last_played_at ? when(u.last_played_at) : t("Never"),
                      },
                      {
                        label: t("30 days"),
                        flex: 0.7,
                        figure: true,
                        text: (u) => u.played_ms_30d ? playedTime(u.played_ms_30d) : "–",
                      },
                      {
                        label: t("Devices"),
                        flex: 0.9,
                        figure: true,
                        text: (u) => count(u.sessions),
                      },
                    ]}
                    actions={(u) => (
                      <Button
                        small
                        id={"edit-user-" + u.username}
                        label={t("Edit")}
                        about={u.username}
                        press={() => dialog.set({ kind: "edit", user: u })}
                      />
                    )}
                  />
                )
                : null}
              <Text style={[type.meta, { fontSize: 12 }]}>
                {t(
                  "A role change, password reset or disabling signs the account out on every device.",
                )}
              </Text>
            </Part>
          )
          : (
            <Part
              id="sessions"
              title={t("Signed-in devices")}
              note={sessions.data() ? count(sessions.data()!.length) : undefined}
            >
              <Pending live={sessions} id="sessions" what={t("the signed-in devices")} />
              <Freshness live={sessions} id="sessions" />
              {sessions.data()
                ? (
                  <Table
                    id="session-table"
                    long
                    rows={sessions.data()!}
                    keyOf={(s) => s.id}
                    empty={t("No device is signed in.")}
                    actionsWidth={230}
                    columns={[
                      {
                        label: t("Account"),
                        flex: 1.2,
                        cell: (s) => (
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Text style={[type.title, { fontSize: 14 }]}>{s.username}</Text>
                            {s.client_name ? <Text style={type.meta}>{s.client_name}</Text> : null}
                            {s.current
                              ? <Badge id="current-session" label={t("This app")} tone="accent" />
                              : null}
                            {s.api_token ? <Badge label={t("API token")} tone="quiet" /> : null}
                          </View>
                        ),
                      },
                      { label: t("Signed in"), flex: 1, text: (s) => when(s.created_at) },
                      {
                        label: t("Expires"),
                        flex: 1,
                        // A token without an end is stored with a date in the year 9999.
                        text: (s) =>
                          s.expires_at.startsWith("9999") ? t("Never") : when(s.expires_at),
                      },
                    ]}
                    actions={(s) => (
                      <>
                        {s.abilities && s.client_name && !s.api_token && s.app !== "subsonic"
                          ? (
                            <Button
                              small
                              quiet
                              id={"abilities-" + s.id}
                              label={t("Can play")}
                              about={s.client_name + ", " + s.username}
                              press={() => device.set(s)}
                            />
                          )
                          : null}
                        <Button
                          small
                          id={"revoke-" + s.id}
                          label={s.api_token ? t("Revoke") : t("Sign out")}
                          about={t("{username}, signed in {createdAt}", {
                            username: s.username,
                            createdAt: when(s.created_at),
                          })}
                          press={() =>
                            confirm.ask({
                              title: s.api_token
                                ? t("Revoke API token")
                                : t("Sign out this device?"),
                              text: s.api_token
                                ? t(
                                  "Revoke the token “{client}” of {username}? Whatever uses it loses access at once.",
                                  { client: s.client_name ?? "", username: s.username },
                                )
                                : s.current
                                ? t(
                                  "This is the app you use now. You need your password to sign in again.",
                                )
                                : s.client_name
                                ? t(
                                  "Sign out {username} on {client}? What it plays stops, and signing in again there needs the password.",
                                  { username: s.username, client: s.client_name },
                                )
                                : t(
                                  "Sign out this device of {username}? What it plays stops, and signing in again there needs the password.",
                                  { username: s.username },
                                ),
                              action: s.api_token ? t("Revoke token") : t("Sign out"),
                              run: async () => {
                                await admin.revokeSession(s.id);
                                say.say(
                                  s.api_token
                                    ? t("The token of {username} from {createdAt} is revoked.", {
                                      username: s.username,
                                      createdAt: when(s.created_at),
                                    })
                                    : t("Signed out {name}.", {
                                      name: s.client_name || s.username,
                                    }),
                                );
                                refresh();
                              },
                            })}
                        />
                      </>
                    )}
                  />
                )
                : null}
            </Part>
          )}
        {device()
          ? (
            <DeviceAbilities
              device={device()!}
              close={() => device.set(null)}
              saved={(name) => {
                device.set(null);
                say.say(t("Saved what {name} can play.", { name }));
                void sessions.refresh();
              }}
            />
          )
          : null}
        {dialog()?.kind === "create"
          ? (
            <CreateUser
              close={() => dialog.set(null)}
              created={(user, name) => {
                say.say(t("Created {name}. Choose the libraries it can open.", { name }));
                void users.refresh();
                // Its libraries are the next thing to choose.
                queueMicrotask(() => dialog.set(user ? { kind: "edit", user } : null));
              }}
            />
          )
          : dialog()?.kind === "password"
          ? (
            <ResetPassword
              user={dialog()!.user!}
              close={() => dialog.set(null)}
              done={(item) => {
                say.say(item);
                refresh();
              }}
            />
          )
          : dialog()?.kind === "name"
          ? (
            <RenameUser
              user={dialog()!.user!}
              close={() => dialog.set(null)}
              done={(name) => {
                say.say(t("The account is now called {name}.", { name }));
                if (untracked(dialog)?.user?.id === untracked(self)) void renamed(name);
                refresh();
              }}
            />
          )
          : dialog()?.kind === "edit"
          ? (
            <EditUser
              user={dialog()!.user!}
              users={users.data() ?? []}
              libraries={libraries.data() ?? []}
              self={dialog()!.user!.id === self()}
              resetPassword={() => dialog.update((d) => d && { ...d, kind: "password" })}
              rename={() => dialog.update((d) => d && { ...d, kind: "name" })}
              remove={() => {
                const user = untracked(dialog)!.user!;
                dialog.set(null);
                remove(user);
              }}
              close={() => dialog.set(null)}
              done={(item) => {
                say.say(item);
                refresh();
              }}
            />
          )
          : null}
        {confirm.view()}
      </Panel>
    </View>
  );
}
