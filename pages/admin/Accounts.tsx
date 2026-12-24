// Administration › Accounts: users with role, state, library grants and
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
import type { AdminLibrary } from "../../api/admin";
import type { User } from "../../api/types";
import {
  Badge,
  confirmation,
  Field,
  Freshness,
  Manage,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  Switch,
  Table,
} from "./parts";
import { Discovery } from "./Discovery";
import { ListeningServices } from "./Scrobbling";
import { count, named, plural, span, when } from "./format";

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
        <Text style={type.meta}>
          The account starts without library access. Grant libraries after you create it.
        </Text>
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

function Grants(
  p: { user: User; libraries: AdminLibrary[]; close: () => void; done: (text: string) => void },
) {
  const chosen = signal<string[]>(p.user.library_ids);
  const busy = signal(false);
  const error = signal("");
  async function save() {
    busy.set(true);
    error.set("");
    try {
      // The list replaces every grant the account had.
      await admin.changeUser(p.user.id, { library_ids: untracked(chosen) });
      const n = untracked(chosen).length;
      p.done(
        p.user.username +
          (n
            ? " can now read " + plural(n, "library", "libraries") + "."
            : " has no library access now."),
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
      label={"Library access of " + p.user.username}
      title={p.user.username}
      eyebrow="Library access"
      closeId="close-grants"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 10 }}>
        <Text style={type.meta}>
          {"The selection replaces all of " + p.user.username +
            "'s grants. Removing a library also ends its open file links."}
        </Text>
        <Each of={p.libraries} key={(l) => l.id}>
          {(l) => (
            <Switch
              id={"grant-" + l().id}
              name={l().name}
              description={named(l().kind) + " · " + plural(l().paths.length, "folder")}
              on={chosen().includes(l().id)}
              change={(on) =>
                chosen.update((all) => (on ? [...all, l().id] : all.filter((x) => x !== l().id)))}
            />
          )}
        </Each>
        {p.libraries.length
          ? null
          : <Text style={type.body}>The server has no libraries yet.</Text>}
        {error() ? <Notice id="grants-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="grants-save"
            primary
            label={busy() ? "Saving…" : "Save access"}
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
  const dialog = signal<{ kind: "create" | "password" | "grants"; user?: User } | null>(null);
  // The session list marks the one this app uses; the server refuses to
  // disable or demote that account (HTTP 409), so the menu leaves it out.
  const self = computed(() => sessions.data()?.find((s) => s.current)?.user_id);
  const libraryNames = (u: User) =>
    u.library_ids.length
      ? u.library_ids.map((id) =>
        libraries.data()?.find((l) => l.id === id)?.name ?? "Unknown library"
      ).join(", ")
      : "None";
  const refresh = () => {
    void users.refresh();
    void sessions.refresh();
  };
  async function change(u: User, changes: Parameters<typeof admin.changeUser>[1], text: string) {
    try {
      await admin.changeUser(u.id, changes);
      say.say(text);
    } finally {
      refresh();
    }
  }
  function choose(u: User, action: string) {
    if (action === "grants") return dialog.set({ kind: "grants", user: u });
    if (action === "password") return dialog.set({ kind: "password", user: u });
    if (action === "delete") {
      return confirm.ask({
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
    }
    if (action === "enable") {
      return void change(u, { enabled: true }, u.username + " can sign in again.").catch((e) =>
        say.say(describe(e), "poor")
      );
    }
    const asks: Record<
      string,
      [string, string, string, Parameters<typeof admin.changeUser>[1], string]
    > = {
      promote: [
        "Make " + u.username + " an administrator",
        "Give " + u.username +
        " full control of this server? The role change signs the account out on every device.",
        "Make administrator",
        { admin: true },
        u.username + " is an administrator now.",
      ],
      demote: [
        "Remove administrator role",
        "Make " + u.username +
        " a standard account? The role change signs the account out on every device. Library grants stay.",
        "Remove administrator",
        { admin: false },
        u.username + " is a standard account now.",
      ],
      disable: [
        "Disable " + u.username,
        "Disable " + u.username + "? The account cannot sign in, and its " +
        (u.sessions === 1 ? "session ends" : count(u.sessions) + " sessions end") + " now.",
        "Disable account",
        { enabled: false },
        u.username + " is disabled.",
      ],
    };
    const [title, text, label, changes, done] = asks[action];
    confirm.ask({ title, text, action: label, run: () => change(u, changes, done) });
  }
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
                    flex: 0.9,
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
                  { label: "Libraries", flex: 1.4, text: (u) => libraryNames(u) },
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
                  { label: "Sessions", flex: 0.6, figure: true, text: (u) => count(u.sessions) },
                ]}
                actions={(u) => (
                  <Manage
                    id={"manage-" + u.username}
                    label={"Manage " + u.username}
                    choose={(a) => choose(u, a)}
                    items={[
                      { id: "grants", label: "Library access…" },
                      { id: "password", label: "Reset password…" },
                      ...(u.id === self() ? [] : [
                        u.admin
                          ? { id: "demote", label: "Remove administrator role", destructive: true }
                          : { id: "promote", label: "Make administrator" },
                        u.enabled
                          ? { id: "disable", label: "Disable account", destructive: true }
                          : { id: "enable", label: "Enable account" },
                        { id: "delete", label: "Delete account…", destructive: true },
                      ]),
                    ]}
                  />
                )}
              />
            )
            : null}
          <Text style={[type.meta, { fontSize: 12 }]}>
            Administrators need a library grant to browse and play media, like any account. A role
            change, password reset or disabling ends the account's sessions.
          </Text>
        </Part>
        <Part
          id="sessions"
          title="Sessions"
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
                    press={() =>
                      confirm.ask({
                        title: s.api_token ? "Revoke API token" : "Revoke session",
                        text: s.api_token
                          ? "Revoke the token “" + (s.client_name ?? "") + "” of " + s.username +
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
        {dialog()?.kind === "create"
          ? (
            <CreateUser
              close={() => dialog.set(null)}
              created={(_, name) => {
                say.say(
                  "Created " + name +
                    ". It has no library access yet: use Manage › Library access.",
                );
                void users.refresh();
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
          : dialog()?.kind === "grants"
          ? (
            <Grants
              user={dialog()!.user!}
              libraries={libraries.data() ?? []}
              close={() => dialog.set(null)}
              done={(t) => {
                say.say(t);
                refresh();
              }}
            />
          )
          : null}
        {confirm.view()}
        <Discovery />
        <ListeningServices />
      </Panel>
    </View>
  );
}
