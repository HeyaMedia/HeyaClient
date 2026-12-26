// Settings › Server: connect to a Heya server with an address and a sign-in,
// see whether it answers, which libraries the session can read and which
// devices are signed in, and sign out. Sample media stays in the offline
// an account.
import { Nearby, type NearbyServer } from "heya-native";
import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import { center, ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import {
  type ApiError,
  createAdministrator,
  exposed,
  failure,
  forget,
  link,
  needsAdministrator,
  otherServers,
  removeServer,
  request,
  server,
  signIn,
  signOut,
  switchServer,
  username,
} from "../../api/client";
import { live } from "../../api/live";
import {
  changePassword,
  type DeviceSession,
  listSessions,
  revokeSession,
  signOutOthers,
} from "../../api/sessions";
import { notify } from "../../components/Toast";
import { Modal } from "../../components/Modal";
import { passwordError } from "./Accounts";
import { Badge, confirmation, Field, Notice, Panel, Pending } from "./parts";
import { plural, when } from "./format";
import { Group, Row, SwitchChoice, Value } from "../settings/controls";
import { AppPasswords } from "./AppPasswords";
import { Tokens } from "./Tokens";
import { rights } from "../../api/rights";
import { Retry } from "../../components/Retry";

function signInMessage(e: ApiError, address: string) {
  if (e.kind === "address") return e.message;
  if (e.kind === "offline") {
    return "No Heya server answers at " + address + ". Check the address and that the server runs.";
  }
  if (e.kind === "timeout") {
    return "The server at " + address + " took too long to answer. Try again.";
  }
  if (e.kind === "unauthorized") {
    return "The username or password is wrong, or the account is disabled (HTTP 401).";
  }
  if (e.kind === "busy" && e.code !== "too_many_attempts") {
    return "The server is busy with other sign-ins. Try again in a moment (HTTP 429).";
  }
  if (e.kind === "missing") {
    return "This address answers, but not as a Heya server (HTTP 404). Check the address and port.";
  }
  return e.message;
}

/** Why a sign-out did not reach the server; shown until the next sign-in. */
const farewell = signal("");

/** Looks for servers on the home network on request. Choosing one only fills in its address. */
function NearbyServers(p: { choose: (address: string) => void; disabled: boolean }) {
  const found = signal<NearbyServer[]>([]);
  const state = signal<"idle" | "busy" | "done" | "failed">("idle");
  async function find() {
    if (untracked(state) === "busy") return;
    state.set("busy");
    try {
      found.set(await Nearby.servers());
      state.set("done");
    } catch {
      found.set([]);
      state.set("failed");
    }
  }
  const note = () =>
    state() === "failed"
      ? "This device could not look for servers. Enter the address instead."
      : state() === "done" && !found().length
      ? "No server announces itself here. Enter the address, or turn on Home network in Administration › Network."
      : "";
  return (
    <View style={{ gap: 10, alignItems: "flex-start" }}>
      <Button
        id="find-servers"
        small
        icon="search"
        label={state() === "busy" ? "Looking…" : "Find servers on this network"}
        disabled={p.disabled || state() === "busy"}
        press={() => void find()}
      />
      {note() ? <Text testID="no-servers" style={type.meta}>{note()}</Text> : null}
      {found().length
        ? (
          <View style={{ alignSelf: "stretch" }}>
            <Group title="Servers on this network">
              <Each of={found()} key={(s) => s.address}>
                {(s) => (
                  <Row name={s().name} description={s().address}>
                    <Button
                      small
                      id={"found-" + s().address}
                      label="Use this server"
                      disabled={p.disabled}
                      press={() => p.choose(s().address)}
                    />
                  </Row>
                )}
              </Each>
            </Group>
          </View>
        )
        : null}
    </View>
  );
}

/** The server at the typed address has no account yet, so the form creates the first one. */
export const firstAccount = signal(false);

const bare = (address: string) => address.replace(/^https?:\/\//, "");

/** The servers this device is signed in to, and the way to change between them. */
function Servers(p: { add?: () => void }) {
  const busy = signal("");
  const error = signal("");
  async function change(address: string) {
    if (untracked(busy)) return;
    busy.set(address);
    error.set("");
    try {
      await switchServer(address);
      farewell.set("");
      notify("Heya now uses " + bare(address) + ".", { tone: "good" });
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "unauthorized"
          ? "Your session on " + bare(address) + " has ended. Add the server again to sign in."
          : bare(address) + " does not answer, so nothing changed.",
      );
    } finally {
      busy.set("");
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <Group title="Servers">
        {p.add
          ? (
            <Row name={bare(server())} description={"Signed in as " + username()}>
              <Badge id="server-in-use" label="In use" tone="good" />
            </Row>
          )
          : null}
        <Each of={otherServers()} key={(s) => s.address}>
          {(s) => (
            <Row name={bare(s().address)} description={"Signed in as " + s().username}>
              <Button
                small
                id={"switch-" + s().address}
                label={busy() === s().address ? "Switching…" : "Switch"}
                disabled={!!busy()}
                press={() => void change(s().address)}
              />
              <Button
                small
                quiet
                id={"remove-" + s().address}
                label="Sign out"
                about={bare(s().address)}
                disabled={!!busy()}
                press={() => void removeServer(s().address)}
              />
            </Row>
          )}
        </Each>
      </Group>
      {error() ? <Notice id="switch-error" tone="poor" text={error()} /> : null}
      {p.add
        ? (
          <View style={row}>
            <Button small id="add-server" icon="plus" label="Add a server" press={p.add} />
          </View>
        )
        : null}
    </View>
  );
}

/** `added`: the form adds a server beside the one in use, and calls this after the sign-in. */
export function SignInForm(p: { added?: () => void }) {
  const adding = !!untracked(() => p.added);
  const address = signal(adding ? "" : untracked(server));
  const name = signal(untracked(username));
  const password = signal("");
  const again = signal("");
  const code = signal("");
  let asked = 0;
  async function ask() {
    const turn = ++asked;
    const typed = untracked(address).trim();
    const needed = !!typed && await needsAdministrator(typed);
    if (turn === asked) firstAccount.set(needed);
  }
  effect(() => {
    address();
    // Typing an address asks once, when it is complete.
    const timer = setTimeout(() => void ask(), 600);
    return () => clearTimeout(timer);
  });
  cleanup(() => {
    asked++;
    queueMicrotask(() => firstAccount.set(false));
  });
  const busy = signal(false);
  const error = signal("");
  async function submit() {
    if (untracked(busy)) return;
    const first = untracked(firstAccount);
    const account = { username: untracked(name).trim(), password: untracked(password) };
    const problem = first && !untracked(code).trim()
      ? "Enter the code from the server log."
      : !account.username || !account.password
      ? "Enter a username and a password."
      : !first
      ? ""
      : [...account.username].length > 100
      ? "Use at most 100 characters for the username."
      : passwordError(account.password) ||
        (account.password !== untracked(again) ? "The two passwords differ." : "");
    if (problem) return error.set(problem);
    busy.set(true);
    error.set("");
    try {
      if (first) {
        await createAdministrator(untracked(address), { ...account, code: untracked(code).trim() });
        // The account exists now, also when the sign-in after it fails.
        firstAccount.set(false);
      }
      await signIn(untracked(address), account.username, account.password);
      password.set("");
      farewell.set("");
      p.added?.();
    } catch (e) {
      const f = failure(e);
      if (first && f.kind === "missing") {
        firstAccount.set(false);
        error.set("This server has an account already. Sign in with it.");
      } else if (first && f.code === "too_many_attempts") {
        error.set("There were too many wrong codes. Wait a minute, then try again (HTTP 429).");
      } else {
        error.set(signInMessage(f, untracked(address).trim() || "this address"));
        // The server may have started, or lost its accounts, since the address was typed.
        void ask();
      }
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 16 }}>
      {!adding && otherServers().length ? <Servers /> : null}
      {link() === "expired"
        ? (
          <Notice
            id="session-ended"
            tone="fair"
            text="Your session expired. Sign in again to continue."
          />
        )
        : null}
      <Field
        id="server-address"
        label="Server address"
        value={address()}
        change={(v) => address.set(v)}
        placeholder="http://192.168.1.20:3070"
        autoComplete="url"
        hint={exposed(address().trim())
          ? "This address uses HTTP. Use HTTPS when the server is on another network, so the password stays private."
          : "The address and port of the Heya server, such as http://127.0.0.1:3070."}
        submit={() => void submit()}
      />
      {Nearby.available()
        ? <NearbyServers choose={(found) => address.set(found)} disabled={busy()} />
        : null}
      {firstAccount()
        ? (
          <>
            <Text testID="first-account" style={[type.body, { color: ink.secondary }]}>
              This server has no account yet. Create the administrator with the code from the server
              log. The server prints the code each time it starts.
            </Text>
            <Field
              id="setup-code"
              label="Code from the server log"
              value={code()}
              change={(v) => code.set(v)}
              autoComplete="off"
              submit={() => void submit()}
            />
          </>
        )
        : null}
      <View style={[row, { gap: 14, flexWrap: "wrap", alignItems: "flex-start" }]}>
        <Field
          id="server-username"
          label="Username"
          value={name()}
          change={(v) => name.set(v)}
          autoComplete="username"
          submit={() => void submit()}
        />
        <Field
          id="server-password"
          label="Password"
          value={password()}
          change={(v) => password.set(v)}
          masked
          autoComplete={firstAccount() ? "new-password" : "current-password"}
          submit={() => void submit()}
        />
        {firstAccount()
          ? (
            <Field
              id="setup-password-again"
              label="Repeat the password"
              value={again()}
              change={(v) => again.set(v)}
              masked
              autoComplete="new-password"
              submit={() => void submit()}
            />
          )
          : null}
      </View>
      {firstAccount()
        ? (
          <Text testID="setup-online" style={[type.meta, { lineHeight: 19 }]}>
            Heya looks up intros and credits at TheIntroDB and AniSkip. In time they see the titles
            of your movies and series, and the address of this server. You can turn it off in
            Settings, under Skip intro/credits.
          </Text>
        )
        : null}
      {error() ? <Notice id="sign-in-error" tone="poor" text={error()} /> : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          id="sign-in"
          primary
          icon="server"
          label={firstAccount()
            ? busy() ? "Creating…" : "Create administrator"
            : busy()
            ? "Signing in…"
            : "Sign in"}
          disabled={busy()}
          press={() => void submit()}
        />
        {!address()
          ? (
            <Button
              id="use-local"
              quiet
              label="Use local server"
              press={() => address.set("http://127.0.0.1:3070")}
              disabled={busy()}
            />
          )
          : null}
        {!adding && server()
          ? (
            <Button
              id="forget-server"
              quiet
              label="Forget address"
              press={() => {
                address.set("");
                void forget();
              }}
              disabled={busy()}
            />
          )
          : null}
      </View>
    </View>
  );
}

/** Albums and songs of a music library. The library list only counts its artists. */
function MusicCount(p: { id: string; artists: number }) {
  const id = untracked(() => p.id);
  const page = live(() => request("GET", "/v1/browse", { query: { library_id: id, limit: 1 } }));
  const totals = () => {
    const data = page.data();
    return data && "totals" in data ? data.totals : undefined;
  };
  return (
    <Value
      text={totals()?.track != null
        ? plural(totals()!.album ?? 0, "album") + ", " + plural(totals()!.track, "song")
        : page.loading()
        ? ""
        : plural(p.artists, "artist")}
    />
  );
}

function Access() {
  const libraries = live(() => request("GET", "/v1/libraries"));
  return (
    <>
      {libraries.data()
        ? (
          libraries.data()!.length
            ? (
              <Group title="Library access">
                <Each of={libraries.data()!} key={(l) => l.id}>
                  {(l) => (
                    <Row name={l().name}>
                      {l().kind === "music"
                        ? <MusicCount id={l().id} artists={l().roots} />
                        : <Value text={plural(l().roots, "title")} />}
                    </Row>
                  )}
                </Each>
              </Group>
            )
            : (
              <Notice
                id="no-library-access"
                tone="fair"
                text="This account has no library access, so it cannot browse or play media. A server administrator can grant libraries in Administration › Users. Administrators need a grant too."
              />
            )
        )
        : libraries.error()
        ? (
          <Notice
            id="library-access-error"
            tone={libraries.error()!.kind === "offline" ? "fair" : "poor"}
            text={libraries.error()!.message}
            action={
              <Retry
                small
                id="library-access-retry"
                icon="restart"
                label="Retry"
                press={() => void libraries.refresh()}
              />
            }
          />
        )
        : <Text style={[type.meta, { paddingHorizontal: 2 }]}>Checking library access…</Text>}
    </>
  );
}

/** A new password for the signed-in account. The server ends its other sessions. */
function ChangePassword(p: { close: () => void }) {
  const old = signal("");
  const next = signal("");
  const again = signal("");
  const tokens = signal(false);
  const busy = signal(false);
  const error = signal("");
  async function save() {
    if (untracked(busy)) return;
    const password = untracked(next);
    const problem = !untracked(old) ? "Enter your current password." : passwordError(password) ||
      (password !== untracked(again) ? "The two new passwords differ." : "");
    if (problem) return error.set(problem);
    busy.set(true);
    error.set("");
    try {
      await changePassword(untracked(old), password, untracked(tokens));
      notify(
        "Your password is changed. Your other devices are signed out" +
          (untracked(tokens) ? " and your API tokens are revoked." : "."),
        { tone: "good" },
      );
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(f.code === "wrong_password" ? "The current password is not right." : f.message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Change password"
      title="Change password"
      closeId="close-change-password"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="password-current"
          label="Current password"
          value={old()}
          change={(v) => old.set(v)}
          masked
          autoComplete="current-password"
        />
        <Field
          id="password-new"
          label="New password"
          value={next()}
          change={(v) => next.set(v)}
          masked
          autoComplete="new-password"
          hint="A long phrase is harder to guess than a short, complicated word."
        />
        <Field
          id="password-again"
          label="New password again"
          value={again()}
          change={(v) => again.set(v)}
          masked
          autoComplete="new-password"
          submit={() => void save()}
        />
        <SwitchChoice
          id="password-tokens"
          name="Revoke my API tokens too"
          description="Turn this on if someone else may know your password."
          checked={tokens()}
          change={(on) => tokens.set(on)}
        />
        <Text style={type.meta}>This device stays signed in. Your other devices sign out.</Text>
        {error() ? <Notice id="password-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="password-save"
            primary
            label={busy() ? "Changing…" : "Change password"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** Every unexpired sign-in of this account, this device first, each with Sign out. */
function Devices(p: { leave: () => Promise<void> }) {
  const sessions = live(() => listSessions());
  const ask = confirmation();
  const name = (s: DeviceSession) => s.client_name?.trim() || "Unknown device";
  const others = () => (sessions.data() ?? []).filter((s) => !s.current).length;
  const sorted = () =>
    (sessions.data() ?? []).filter((s) => s.app !== "subsonic").sort((a, b) =>
      Number(b.current) - Number(a.current)
    );
  const apps = () => (sessions.data() ?? []).filter((s) => s.app === "subsonic");
  const elsewhere = () => {
    const devices = others() - apps().length;
    const parts = [
      devices ? plural(devices, "other device") : "",
      apps().length ? plural(apps().length, "music app") : "",
    ];
    return parts.filter(Boolean).join(" and ");
  };
  const music = computed(() => !!rights()?.subsonic || apps().length > 0);
  const removeApp = (s: DeviceSession) =>
    ask.ask({
      title: "Remove " + name(s),
      text: "Remove the password of " + name(s) +
        "? The app stops playing and can no longer sign in. This cannot be undone.",
      action: "Remove app",
      run: async () => {
        await revokeSession(s.id);
        sessions.set((untracked(sessions.data) ?? []).filter((x) => x.id !== s.id));
        notify("Removed " + name(s) + ".", { tone: "good" });
      },
    });
  const end = (s: DeviceSession) =>
    s.current
      ? ask.ask({
        title: "Sign out of this device",
        text: "Sign out of " + server().replace(/^https?:\/\//, "") +
          " on this device? You need your password to sign in again.",
        action: "Sign out",
        run: p.leave,
      })
      : ask.ask({
        title: "Sign out " + name(s),
        text: "Sign out " +
          name(s) +
          "? " +
          (s.valid_tickets
            ? "Its session and " + plural(s.valid_tickets, "open file link") + " end now."
            : "Its session ends now.") +
          " Signing in again there needs your password.",
        action: "Sign out device",
        run: async () => {
          await revokeSession(s.id);
          sessions.set((untracked(sessions.data) ?? []).filter((x) => x.id !== s.id));
          notify("Signed out " + name(s) + ".", { tone: "good" });
        },
      });
  return (
    <>
      <Pending live={sessions} id="sessions" what="signed-in devices" />
      {sessions.data()
        ? (
          <Group
            title="Signed-in devices"
            note={String(sorted().length)}
            footer="Signing out a device ends its session and the file links it opened."
          >
            <Each of={sorted()} key={(s) => s.id}>
              {(s) => (
                <Row
                  id={"session-" + s().id}
                  name={name(s())}
                  description={"Signed in " +
                    when(s().created_at) +
                    "  ·  Expires " +
                    when(s().expires_at) +
                    "  ·  " +
                    plural(s().valid_tickets, "open file link")}
                >
                  <View style={[row, { gap: 10 }]}>
                    {s().current
                      ? <Badge id="session-current" label="This device" tone="accent" />
                      : null}
                    <Button
                      small
                      id={"session-sign-out-" + s().id}
                      label="Sign out"
                      press={() => end(s())}
                    />
                  </View>
                </Row>
              )}
            </Each>
            {others()
              ? (
                <Row
                  name="Everywhere else"
                  description={"Sign out " + elsewhere() + " at once."}
                >
                  <Button
                    small
                    id="sessions-sign-out-others"
                    label="Sign out others"
                    press={() =>
                      ask.ask({
                        title: "Sign out other devices",
                        text: "Sign out " + elsewhere() +
                          "? What they play stops, and signing in again needs your password. This device stays signed in." +
                          (apps().length
                            ? " The passwords of your music apps stop working too."
                            : ""),
                        action: "Sign out other devices",
                        run: async () => {
                          const { revoked } = await signOutOthers();
                          sessions.set((untracked(sessions.data) ?? []).filter((x) => x.current));
                          notify("Signed out " + plural(revoked, "device") + ".", {
                            tone: "good",
                          });
                        },
                      })}
                  />
                </Row>
              )
              : null}
          </Group>
        )
        : null}
      {music()
        ? (
          <AppPasswords
            apps={apps()}
            open={!!rights()?.subsonic}
            changed={() => sessions.refresh()}
            remove={removeApp}
          />
        )
        : null}
      {ask.view()}
    </>
  );
}

function SignedIn() {
  const leaving = signal(false);
  const changing = signal(false);
  const adding = signal(false);
  async function leave() {
    leaving.set(true);
    const confirmed = await signOut();
    leaving.set(false);
    if (!confirmed) {
      farewell.set(
        "Signed out on this device. The server did not answer, so the session stays valid there until it expires or an administrator revokes it.",
      );
    }
  }
  return (
    <View style={{ gap: 24 }}>
      <View
        style={[
          row,
          {
            gap: 16,
            padding: 18,
            borderRadius: radius.card,
            backgroundColor: ink.surface,
            borderWidth: 1,
            borderColor: ink.rule,
            flexWrap: "wrap",
          },
        ]}
      >
        <View
          style={[center, { width: 56, height: 56, borderRadius: 28, backgroundImage: ink.avatar }]}
        >
          <Text style={[type.section, { color: ink.onPrimary }]}>
            {(username() || "?").charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
          <Text style={[type.section, { numberOfLines: 1 }]}>{username() || "Signed in"}</Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>
            {server().replace(/^https?:\/\//, "")}
          </Text>
        </View>
        <View style={{ alignSelf: "center" }}>
          <Badge
            id="connection"
            label={link() === "offline" ? "Server unreachable" : "Signed in"}
            tone={link() === "offline" ? "fair" : "good"}
          />
        </View>
      </View>
      <Servers add={() => adding.set(true)} />
      <Access />
      <Devices leave={() => leave()} />
      <Tokens />
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          id="change-password"
          icon="settings"
          label="Change password"
          press={() => changing.set(true)}
        />
        <Button
          id="sign-out"
          icon="close"
          label={leaving() ? "Signing out…" : "Sign out"}
          disabled={leaving()}
          press={() => void leave()}
        />
      </View>
      {changing() ? <ChangePassword close={() => changing.set(false)} /> : null}
      {adding()
        ? (
          <Modal
            form
            label="Add a server"
            title="Add a server"
            closeId="close-add-server"
            close={() => adding.set(false)}
          >
            <SignInForm added={() => adding.set(false)} />
          </Modal>
        )
        : null}
    </View>
  );
}

export function ServerPanel() {
  // Switch views only when the session starts or ends, so typing is kept.
  const session = computed(() => link() === "online" || link() === "offline");
  return (
    <Panel>
      <View style={{ maxWidth: 760, width: "100%" }}>
        <View style={{ gap: 16 }}>
          {link() === "none"
            ? (
              <Text style={[type.body, { maxWidth: 640 }]}>
                Sign in to browse the libraries shared with your account.
              </Text>
            )
            : null}
          {farewell() ? <Notice id="sign-out-note" tone="fair" text={farewell()} /> : null}
          {session() ? <SignedIn /> : <SignInForm />}
        </View>
      </View>
    </Panel>
  );
}
