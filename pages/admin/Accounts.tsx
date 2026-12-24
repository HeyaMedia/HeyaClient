// Administration › Users: users with role, state, library grants and
// sessions; new standard accounts; role, state, password and grant changes;
// and every unexpired sign-in with a revoke action.
import { Clipboard, computed, signal, Text, untracked, View } from "nsh";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import type { User } from "../../api/types";
import {
  Badge,
  Choices,
  confirmation,
  Field,
  Freshness,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { accessText, EditUser, limitsText, unlimited, usualRights } from "./EditUser";
import { ListeningServices } from "./Scrobbling";
import { count, span, when } from "./format";

/** Hours keep counting past a day, so accounts compare at a glance. */
const playedTime = (ms: number) =>
  ms < 3_600_000 ? span(ms / 1000) : count(Math.round(ms / 3_600_000)) + " h";

export function passwordError(value: string) {
  const bytes = new TextEncoder().encode(value).length;
  if (bytes === 0) return "Enter a password.";
  if (bytes > 1024) return "Password is too long. Use at most 1024 UTF-8 bytes.";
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
        label="Generate and copy a password"
        press={() => {
          const password = newPassword();
          p.choose(password);
          void Clipboard.writeText(password).then(
            () => notify("Copied the new password.", { tone: "good" }),
            () => notify("Could not copy the password.", { tone: "poor" }),
          );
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
    if (!n) return error.set("Enter a username.");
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
        admin: false,
        enabled: true,
        library_ids: [],
        all_libraries: false,
        sessions: 0,
        played_ms_30d: 0,
        streaming: unlimited,
        permissions: usualRights,
      }, n);
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "conflict"
          ? "The username “" + n + "” is taken (HTTP 409)."
          : f.kind === "invalid"
          ? "The server did not accept this username or password (HTTP 400). Check the username for invalid characters."
          : f.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Create account"
      title="Create account"
      eyebrow="Standard account"
      closeId="close-create-user"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="new-username"
          label="Username"
          value={name()}
          change={(v) => name.set(v)}
          autoComplete="off"
        />
        <Field
          id="new-password"
          label="Password"
          value={password()}
          change={(v) => password.set(v)}
          masked
          autoComplete="new-password"
          hint="A long phrase is harder to guess than a short, complicated word."
          submit={() => void create()}
        />
        <SuggestPassword choose={password.set} />
        <Text style={type.meta}>You choose its libraries in the next step.</Text>
        {error() ? <Notice id="create-user-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="create-user-save"
            primary
            icon="plus"
            label={busy() ? "Creating…" : "Create account"}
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
        "The password of " + p.user.username + " is reset. Every session of the account ended.",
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
      label={"Reset password of " + p.user.username}
      title={p.user.username}
      eyebrow="Reset password"
      closeId="close-reset"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="reset-password"
          label="New password"
          value={password()}
          change={(v) => password.set(v)}
          masked
          autoComplete="new-password"
          hint="A long phrase is harder to guess than a short, complicated word."
          submit={() => void save()}
        />
        <SuggestPassword choose={password.set} />
        <Notice
          tone="fair"
          text={"Resetting the password signs " + p.user.username + " out on every device."}
        />
        {error() ? <Notice id="reset-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="reset-save"
            primary
            label={busy() ? "Saving…" : "Reset password"}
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
  const users = live(admin.users, () => 15000);
  const sessions = live(admin.sessions, () => 15000);
  const libraries = live(admin.libraries);
  const tab = signal("accounts");
  const dialog = signal<{ kind: "create" | "password" | "edit"; user?: User } | null>(null);
  // The session list marks the one this app uses. The server refuses to
  // disable or demote that account, so its window says why.
  const self = computed(() => sessions.data()?.find((s) => s.current)?.user_id);
  const refresh = () => {
    void users.refresh();
    void sessions.refresh();
  };
  const remove = (u: User) =>
    confirm.ask({
      title: "Delete " + u.username + "?",
      text:
        "This permanently removes the account, saved progress, library access, and all sessions. Media files stay on disk.",
      action: "Delete account",
      run: async () => {
        await admin.deleteUser(u.id);
        say.say("Deleted the account for " + u.username + ".");
        refresh();
      },
    });
  const totals = () => {
    const userList = users.data() ?? [];
    const sessionList = sessions.data() ?? [];
    const disabledCount = userList.filter((u) => !u.enabled).length;
    return [
      { label: "Accounts", value: count(userList.length) },
      { label: "Administrators", value: count(userList.filter((u) => u.admin).length) },
      {
        label: "Disabled",
        value: count(disabledCount),
        color: disabledCount ? ink.poor : undefined,
      },
      { label: "Active sessions", value: count(sessionList.length) },
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger cells={totals()} />
      </View>
      <Panel wide>
        {say.view("accounts-outcome")}
        <Choices
          id="users-tab"
          name="Users"
          items={[
            { id: "accounts", label: "Accounts" },
            {
              id: "devices",
              label: "Signed-in devices" +
                (sessions.data() ? " " + count(sessions.data()!.length) : ""),
            },
          ]}
          value={tab()}
          choose={(id) => tab.set(id)}
        />
        {tab() === "accounts"
          ? (
            <Part
              id="users"
              title="Accounts"
              note={users.data() ? count(users.data()!.length) : undefined}
              extra={
                <Button
                  small
                  primary
                  id="create-user"
                  icon="plus"
                  label="Create account"
                  press={() => dialog.set({ kind: "create" })}
                />
              }
            >
              <Pending live={users} id="users" what="accounts" />
              <Freshness live={users} id="users" />
              {users.data()
                ? (
                  <Table
                    id="user-table"
                    rows={users.data()!}
                    keyOf={(u) => u.id}
                    empty="No accounts yet. Create an account to get started."
                    emptyAction={
                      <Button
                        small
                        primary
                        icon="plus"
                        label="Create account"
                        press={() => dialog.set({ kind: "create" })}
                      />
                    }
                    actionsWidth={110}
                    columns={[
                      {
                        label: "Account",
                        flex: 1.3,
                        cell: (u) => (
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Text style={[type.title, { fontSize: 14 }]}>{u.username}</Text>
                            {u.id === self() ? <Badge label="This app" tone="accent" /> : null}
                          </View>
                        ),
                      },
                      {
                        label: "Role",
                        flex: 1.1,
                        cell: (u) => (
                          <Badge
                            id={"role-" + u.username}
                            label={u.admin ? "Administrator" : "Standard"}
                            tone={u.admin ? "accent" : "quiet"}
                          />
                        ),
                      },
                      {
                        label: "State",
                        flex: 0.8,
                        cell: (u) => (
                          <Badge
                            id={"state-" + u.username}
                            label={u.enabled ? "Enabled" : "Disabled"}
                            tone={u.enabled ? "good" : "poor"}
                          />
                        ),
                      },
                      {
                        label: "Libraries",
                        flex: 1.2,
                        text: (u) =>
                          accessText(u, libraries.data()?.length ?? u.library_ids.length),
                      },
                      { label: "Streaming", flex: 1.1, text: (u) => limitsText(u.streaming) },
                      {
                        label: "Last played",
                        flex: 1,
                        text: (u) => u.last_played_at ? when(u.last_played_at) : "Never",
                      },
                      {
                        label: "30 days",
                        flex: 0.7,
                        figure: true,
                        text: (u) => u.played_ms_30d ? playedTime(u.played_ms_30d) : "–",
                      },
                      {
                        label: "Sessions",
                        flex: 0.6,
                        figure: true,
                        text: (u) => count(u.sessions),
                      },
                    ]}
                    actions={(u) => (
                      <Button
                        small
                        id={"edit-user-" + u.username}
                        label="Edit"
                        about={u.username}
                        press={() => dialog.set({ kind: "edit", user: u })}
                      />
                    )}
                  />
                )
                : null}
              <Text style={[type.meta, { fontSize: 12 }]}>
                A role change, password reset or disabling signs the account out on every device.
              </Text>
            </Part>
          )
          : (
            <Part
              id="sessions"
              title="Signed-in devices"
              note={sessions.data() ? count(sessions.data()!.length) : undefined}
            >
              <Pending live={sessions} id="sessions" what="sessions" />
              <Freshness live={sessions} id="sessions" />
              {sessions.data()
                ? (
                  <Table
                    id="session-table"
                    long
                    rows={sessions.data()!}
                    keyOf={(s) => s.id}
                    empty="No active sessions."
                    actionsWidth={110}
                    columns={[
                      {
                        label: "Account",
                        flex: 1.2,
                        cell: (s) => (
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Text style={[type.title, { fontSize: 14 }]}>{s.username}</Text>
                            {s.client_name ? <Text style={type.meta}>{s.client_name}</Text> : null}
                            {s.current
                              ? <Badge id="current-session" label="This app" tone="accent" />
                              : null}
                            {s.api_token ? <Badge label="API token" tone="quiet" /> : null}
                          </View>
                        ),
                      },
                      { label: "Signed in", flex: 1, text: (s) => when(s.created_at) },
                      {
                        label: "Expires",
                        flex: 1,
                        // A token without an end is stored with a date in the year 9999.
                        text: (s) => s.expires_at.startsWith("9999") ? "Never" : when(s.expires_at),
                      },
                      {
                        label: "File links",
                        flex: 0.7,
                        figure: true,
                        text: (s) => count(s.valid_tickets),
                      },
                    ]}
                    actions={(s) => (
                      <Button
                        small
                        id={"revoke-" + s.id}
                        label="Revoke"
                        about={s.username + ", signed in " + when(s.created_at)}
                        press={() =>
                          confirm.ask({
                            title: s.api_token ? "Revoke API token" : "Revoke session",
                            text: s.api_token
                              ? "Revoke the token “" + (s.client_name ?? "") + "” of " +
                                s.username +
                                "? Whatever uses it loses access at once."
                              : s.current
                              ? "Revoke the session this app uses? The app signs out, and you need to sign in again in Settings › Server."
                              : "Revoke the session of " + s.username +
                                (s.client_name ? " on " + s.client_name : "") + " from " +
                                when(s.created_at) + "? That device signs out, and its " +
                                count(s.valid_tickets) + " open file links stop working.",
                            action: s.api_token ? "Revoke token" : "Revoke session",
                            run: async () => {
                              await admin.revokeSession(s.id);
                              say.say(
                                (s.api_token ? "The token of " : "The session of ") + s.username +
                                  " from " + when(s.created_at) +
                                  " is revoked.",
                              );
                              refresh();
                            },
                          })}
                      />
                    )}
                  />
                )
                : null}
            </Part>
          )}
        {dialog()?.kind === "create"
          ? (
            <CreateUser
              close={() => dialog.set(null)}
              created={(user, name) => {
                say.say("Created " + name + ". Choose the libraries it can open.");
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
              done={(t) => {
                say.say(t);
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
              remove={() => {
                const user = untracked(dialog)!.user!;
                dialog.set(null);
                remove(user);
              }}
              close={() => dialog.set(null)}
              done={(t) => {
                say.say(t);
                refresh();
              }}
            />
          )
          : null}
        {confirm.view()}
        {tab() === "accounts" ? <ListeningServices /> : null}
      </Panel>
    </View>
  );
}
