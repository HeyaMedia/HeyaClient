// Settings › Server: connect to a Heya server with an address and a sign-in,
// see whether it answers, which libraries the session can read and which
// devices are signed in, and sign out. Sample media stays in the offline
// an account.
import { Nearby, type NearbyServer } from "heya-native";
import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import { center, curve, ink, rounding, row, slab, type } from "../../theme";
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
  way,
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
import { ago, stamp, when } from "./format";
import { Group, Row, SwitchChoice, Value } from "../settings/controls";
import { AllowDevice } from "./AllowDevice";
import { AppPasswords } from "./AppPasswords";
import { Tokens } from "./Tokens";
import { ChangeUsername, TwoStepGroup } from "./TwoStep";
import { rights } from "../../api/rights";
import { Retry } from "../../components/Retry";

function signInMessage(e: ApiError, address: string) {
  if (e.code === "two_step_code_wrong") return e.message;
  if (e.kind === "address") return e.message;
  if (e.kind === "offline") {
    return t("No Heya server answers at {address}. Check the address and that the server runs.", {
      address,
    });
  }
  if (e.kind === "timeout") {
    return t("The server at {address} took too long to answer. Try again.", { address });
  }
  if (e.kind === "unauthorized") {
    return t("The username or password is wrong, or the account is disabled (HTTP 401).");
  }
  if (e.kind === "busy" && e.code !== "too_many_attempts") {
    return t("The server is busy with other sign-ins. Try again in a moment (HTTP 429).");
  }
  if (e.kind === "missing") {
    return t(
      "This address answers, but not as a Heya server (HTTP 404). Check the address and port.",
    );
  }
  return e.message;
}

/** Why a sign-out did not reach the server; shown until the next sign-in. */
const farewell = signal("");

/**
 * Looks for servers on the home network, by itself where a new server is wanted (`now`).
 * Choosing one only fills in its address.
 */
function NearbyServers(
  p: { choose: (address: string) => void; chosen: string; now: boolean; disabled: boolean },
) {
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
  if (untracked(() => p.now)) queueMicrotask(() => void find());
  const note = () =>
    state() === "failed"
      ? t("This device could not look for servers. Enter the address below.")
      : state() === "done" && !found().length
      ? t(
        "Heya found no server on this network. Enter its address below.",
      )
      : "";
  return (
    <View style={{ gap: 10, alignItems: "flex-start" }}>
      {found().length
        ? (
          <View style={{ alignSelf: "stretch" }}>
            <Group title={t("Servers on this network")}>
              <Each of={found()} key={(s) => s.address}>
                {(s) => (
                  <Row name={s().name} description={s().address}>
                    {p.chosen === s().address
                      ? <Badge label={t("Chosen")} tone="accent" />
                      : (
                        <Button
                          small
                          id={"found-" + s().address}
                          label={t("Use this server")}
                          about={s().name}
                          disabled={p.disabled}
                          press={() => p.choose(s().address)}
                        />
                      )}
                  </Row>
                )}
              </Each>
            </Group>
          </View>
        )
        : null}
      <Button
        id="find-servers"
        small
        icon="search"
        label={state() === "busy"
          ? t("Looking…")
          : state() === "idle"
          ? t("Find servers on this network")
          : t("Search again")}
        disabled={p.disabled || state() === "busy"}
        press={() => void find()}
      />
      {note() ? <Text testID="no-servers" style={type.meta}>{note()}</Text> : null}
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
      notify(t("Heya now uses {address}.", { address: bare(address) }), { tone: "good" });
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "unauthorized"
          ? t("Your session on {address} has ended. Add the server again to sign in.", {
            address: bare(address),
          })
          : t("{address} does not answer, so nothing changed.", { address: bare(address) }),
      );
    } finally {
      busy.set("");
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <Group title={t("Servers")}>
        {p.add
          ? (
            <Row
              name={bare(server())}
              description={t("Signed in as {username}", { username: username() })}
            >
              <Badge id="server-in-use" label={t("In use")} tone="good" />
            </Row>
          )
          : null}
        <Each of={otherServers()} key={(s) => s.address}>
          {(s) => (
            <Row
              name={bare(s().address)}
              description={t("Signed in as {username}", { username: s().username })}
            >
              <Button
                small
                id={"switch-" + s().address}
                label={busy() === s().address ? t("Switching…") : t("Switch")}
                disabled={!!busy()}
                press={() => void change(s().address)}
              />
              <Button
                small
                quiet
                id={"remove-" + s().address}
                label={t("Sign out")}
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
            <Button small id="add-server" icon="plus" label={t("Add a server")} press={p.add} />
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
  // The server asked for a second step: the password was right.
  const second = signal(false);
  const secondCode = signal("");
  const restart = () => {
    second.set(false);
    secondCode.set("");
  };
  async function submit() {
    if (untracked(busy)) return;
    const first = untracked(firstAccount);
    const account = { username: untracked(name).trim(), password: untracked(password) };
    const problem = first && !untracked(code).trim()
      ? t("Enter the code from the server log.")
      : !account.username || !account.password
      ? t("Enter a username and a password.")
      : !first
      ? ""
      : [...account.username].length > 100
      ? t("Use at most 100 characters for the username.")
      : passwordError(account.password) ||
        (account.password !== untracked(again) ? t("The two passwords differ.") : "");
    if (problem) return error.set(problem);
    busy.set(true);
    error.set("");
    try {
      if (first) {
        await createAdministrator(untracked(address), { ...account, code: untracked(code).trim() });
        // The account exists now, also when the sign-in after it fails.
        firstAccount.set(false);
      }
      await signIn(
        untracked(address),
        account.username,
        account.password,
        untracked(second) ? untracked(secondCode).trim() : undefined,
      );
      password.set("");
      restart();
      farewell.set("");
      p.added?.();
    } catch (e) {
      const f = failure(e);
      if (f.code === "code_required") {
        second.set(true);
      } else if (first && f.kind === "missing") {
        firstAccount.set(false);
        error.set(t("This server has an account already. Sign in with it."));
      } else if (first && f.code === "too_many_attempts") {
        error.set(t("There were too many wrong codes. Wait a minute, then try again (HTTP 429)."));
      } else {
        error.set(signInMessage(f, untracked(address).trim() || t("this address")));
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
            text={t("Your session expired. Sign in again to continue.")}
          />
        )
        : null}
      {Nearby.available()
        ? (
          <NearbyServers
            choose={(found) => address.set(found)}
            chosen={address().trim()}
            now={adding || !untracked(username)}
            disabled={busy()}
          />
        )
        : null}
      <Field
        id="server-address"
        label={t("Server address")}
        value={address()}
        change={(v) => address.set(v)}
        placeholder="http://192.168.1.20:3070"
        autoComplete="url"
        hint={exposed(address().trim())
          ? t(
            "This address uses HTTP. Use HTTPS when the server is on another network, so the password stays private.",
          )
          : t("The address and port of the Heya server, such as http://127.0.0.1:3070.")}
        submit={() => void submit()}
      />
      {firstAccount()
        ? (
          <>
            <Text testID="first-account" style={[type.body, { color: ink.secondary }]}>
              {t(
                "This server has no account yet. Create the administrator with the code from the server log. The server prints the code each time it starts.",
              )}
            </Text>
            <Field
              id="setup-code"
              label={t("Code from the server log")}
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
          label={t("Username")}
          value={name()}
          change={(v) => {
            name.set(v);
            restart();
          }}
          autoComplete="username"
          submit={() => void submit()}
        />
        <Field
          id="server-password"
          label={t("Password")}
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
              label={t("Repeat the password")}
              value={again()}
              change={(v) => again.set(v)}
              masked
              autoComplete="new-password"
              submit={() => void submit()}
            />
          )
          : null}
      </View>
      {second()
        ? (
          <Field
            id="sign-in-code"
            focus
            label={t("Code from your authenticator app")}
            value={secondCode()}
            change={(v) => secondCode.set(v)}
            autoComplete="off"
            hint={t("Without your phone, use one of your recovery codes.")}
            submit={() => void submit()}
          />
        )
        : null}
      {firstAccount()
        ? (
          <Text testID="setup-online" style={[type.meta, { lineHeight: 19 }]}>
            {t(
              "Heya looks up intros and credits at TheIntroDB and AniSkip. In time they see the titles of your movies and series, and the address of this server. You can turn it off in Settings, under Skip intro/credits.",
            )}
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
            ? busy() ? t("Creating…") : t("Create administrator")
            : busy()
            ? t("Signing in…")
            : t("Sign in")}
          disabled={busy()}
          press={() => void submit()}
        />
        {!address()
          ? (
            <Button
              id="use-local"
              quiet
              label={t("Use local server")}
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
              label={t("Forget address")}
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
        ? plural(totals()!.album ?? 0, "{n} album, {track}", "{n} albums, {track}", {
          track: plural(totals()!.track, "{n} song", "{n} songs"),
        })
        : page.loading()
        ? ""
        : plural(p.artists, "{n} artist", "{n} artists")}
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
              <Group title={t("Library access")}>
                <Each of={libraries.data()!} key={(l) => l.id}>
                  {(l) => (
                    <Row name={l().name}>
                      {l().kind === "music"
                        ? <MusicCount id={l().id} artists={l().roots} />
                        : <Value text={plural(l().roots, "{n} title", "{n} titles")} />}
                    </Row>
                  )}
                </Each>
              </Group>
            )
            : (
              <Notice
                id="no-library-access"
                tone="fair"
                text={t(
                  "This account has no library access, so it cannot browse or play media. A server administrator can grant libraries in Administration › Users. Administrators need a grant too.",
                )}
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
                label={t("Retry")}
                press={() => void libraries.refresh()}
              />
            }
          />
        )
        : <Text style={[type.meta, { paddingHorizontal: 2 }]}>{t("Checking library access…")}
        </Text>}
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
    const problem = !untracked(old) ? t("Enter your current password.") : passwordError(password) ||
      (password !== untracked(again) ? t("The two new passwords differ.") : "");
    if (problem) return error.set(problem);
    busy.set(true);
    error.set("");
    try {
      await changePassword(untracked(old), password, untracked(tokens));
      notify(
        untracked(tokens)
          ? t(
            "Your password is changed. Your other devices are signed out and your API tokens are revoked.",
          )
          : t("Your password is changed. Your other devices are signed out."),
        { tone: "good" },
      );
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(f.code === "wrong_password" ? t("The current password is not right.") : f.message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Change password")}
      title={t("Change password")}
      closeId="close-change-password"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="password-current"
          label={t("Current password")}
          value={old()}
          change={(v) => old.set(v)}
          masked
          autoComplete="current-password"
        />
        <Field
          id="password-new"
          label={t("New password")}
          value={next()}
          change={(v) => next.set(v)}
          masked
          autoComplete="new-password"
          hint={t("A long phrase is harder to guess than a short, complicated word.")}
        />
        <Field
          id="password-again"
          label={t("New password again")}
          value={again()}
          change={(v) => again.set(v)}
          masked
          autoComplete="new-password"
          submit={() => void save()}
        />
        <SwitchChoice
          id="password-tokens"
          name={t("Revoke my API tokens too")}
          description={t("Turn this on if someone else may know your password.")}
          checked={tokens()}
          change={(on) => tokens.set(on)}
        />
        <Text style={type.meta}>
          {t("This device stays signed in. Your other devices sign out.")}
        </Text>
        {error() ? <Notice id="password-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="password-save"
            primary
            label={busy() ? t("Changing…") : t("Change password")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

const FEW_DEVICES = 5;
const active = (s: DeviceSession) => stamp(s.last_seen_at ?? s.created_at) ?? 0;

/** The sign-ins of this account, this device first, then the last active. */
function Devices(p: { leave: () => Promise<void> }) {
  const sessions = live(() => listSessions());
  const ask = confirmation();
  const allowing = signal(false);
  const name = (s: DeviceSession) => s.client_name?.trim() || t("Unknown device");
  const others = () => (sessions.data() ?? []).filter((s) => !s.current).length;
  const sorted = () =>
    (sessions.data() ?? []).filter((s) => s.app !== "subsonic").sort((a, b) =>
      Number(b.current) - Number(a.current) || active(b) - active(a)
    );
  const all = signal(false);
  const shown = () => all() ? sorted() : sorted().slice(0, FEW_DEVICES);
  const apps = () => (sessions.data() ?? []).filter((s) => s.app === "subsonic");
  const elsewhere = () => {
    const devices = others() - apps().length;
    const parts = [
      devices ? plural(devices, "{n} other device", "{n} other devices") : "",
      apps().length ? plural(apps().length, "{n} music app", "{n} music apps") : "",
    ];
    return parts.filter(Boolean).join(" " + t("and") + " ");
  };
  const music = computed(() => !!rights()?.subsonic || apps().length > 0);
  const removeApp = (s: DeviceSession) =>
    ask.ask({
      title: t("Remove {name}", { name: name(s) }),
      text: t(
        "Remove the password of {name}? The app stops playing and can no longer sign in. This cannot be undone.",
        { name: name(s) },
      ),
      action: t("Remove app"),
      run: async () => {
        await revokeSession(s.id);
        sessions.set((untracked(sessions.data) ?? []).filter((x) => x.id !== s.id));
        notify(t("Removed {name}.", { name: name(s) }), { tone: "good" });
      },
    });
  const endOthers = () =>
    ask.ask({
      title: t("Sign out other devices"),
      text: sentences(
        t(
          "Sign out {elsewhere}? What they play stops, and signing in again needs your password. This device stays signed in.",
          { elsewhere: elsewhere() },
        ),
        apps().length ? t("The passwords of your music apps stop working too.") : "",
      ),
      action: t("Sign out other devices"),
      run: async () => {
        const { revoked } = await signOutOthers();
        sessions.set((untracked(sessions.data) ?? []).filter((x) => x.current));
        notify(
          plural(revoked, "Signed out {n} device.", "Signed out {n} devices."),
          {
            tone: "good",
          },
        );
      },
    });
  const end = (s: DeviceSession) =>
    s.current
      ? ask.ask({
        title: t("Sign out of this device"),
        text: t("Sign out of {server} on this device? You need your password to sign in again.", {
          server: server().replace(/^https?:\/\//, ""),
        }),
        action: t("Sign out"),
        run: p.leave,
      })
      : ask.ask({
        title: t("Sign out {name}", { name: name(s) }),
        text: t(
          "Sign out {name}? What it plays stops, and signing in again there needs your password.",
          { name: name(s) },
        ),
        action: t("Sign out device"),
        run: async () => {
          await revokeSession(s.id);
          sessions.set((untracked(sessions.data) ?? []).filter((x) => x.id !== s.id));
          notify(t("Signed out {name}.", { name: name(s) }), { tone: "good" });
        },
      });
  return (
    <View style={{ gap: 24 }}>
      {allowing()
        ? (
          <AllowDevice
            close={() => allowing.set(false)}
            allowed={(name) => {
              allowing.set(false);
              notify(t("{name} is signed in within a few seconds.", { name }), { tone: "good" });
              // The device fetches its sign-in by itself, a moment later.
              setTimeout(() => void sessions.refresh(), 6000);
            }}
          />
        )
        : null}
      <Pending live={sessions} id="sessions" what={t("signed-in devices")} />
      {sessions.data()
        ? (
          <Group
            title={t("Signed-in devices")}
            note={String(sorted().length)}
            footer={t("What a device plays stops when you sign it out.")}
          >
            <Each of={shown()} key={(s) => s.id}>
              {(s) => (
                <Row
                  id={"session-" + s().id}
                  name={name(s())}
                  description={[
                    s().current
                      ? t("Active now")
                      : s().last_seen_at
                      ? t("Last active {time}", { time: ago(stamp(s().last_seen_at)) })
                      : "",
                    t("Signed in {createdAt}", { createdAt: when(s().created_at) }),
                  ].filter(Boolean).join("  ·  ")}
                >
                  <View style={[row, { gap: 10 }]}>
                    {s().current
                      ? <Badge id="session-current" label={t("This device")} tone="accent" />
                      : null}
                    <Button
                      small
                      id={"session-sign-out-" + s().id}
                      label={t("Sign out")}
                      press={() => end(s())}
                    />
                  </View>
                </Row>
              )}
            </Each>
            {sorted().length > FEW_DEVICES
              ? (
                <View style={{ alignItems: "center", paddingVertical: 8 }}>
                  <Button
                    small
                    quiet
                    id="sessions-all"
                    label={all()
                      ? t("Show fewer")
                      : t("Show all {value}", { value: sorted().length })}
                    press={() => all.set(!untracked(all))}
                  />
                </View>
              )
              : null}
          </Group>
        )
        : null}
      <Group title={t("Sign in with a code")}>
        <Row
          name={t("A television or another device")}
          description={t("A television shows six digits. Enter them here, without a password.")}
        >
          <Button
            small
            id="device-allow"
            label={t("Allow a device")}
            press={() => allowing.set(true)}
          />
        </Row>
      </Group>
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
      {others()
        ? (
          <View style={{ gap: 8, alignItems: "flex-start" }}>
            <Button
              id="sessions-sign-out-others"
              icon="close"
              label={t("Sign out everywhere else")}
              press={endOthers}
            />
            <Text style={type.meta}>
              {t("Sign out {elsewhere} at once.", { elsewhere: elsewhere() })}
            </Text>
          </View>
        )
        : null}
      {ask.view()}
    </View>
  );
}

/** What of the account a page shows. */
type Part = "server" | "account" | "devices" | "security";

function SignedIn(p: { part: Part }) {
  const leaving = signal(false);
  const changing = signal(false);
  const naming = signal(false);
  const adding = signal(false);
  async function leave() {
    leaving.set(true);
    const confirmed = await signOut();
    leaving.set(false);
    if (!confirmed) {
      farewell.set(
        t("Signed out on this device. The server did not answer, so the session stays valid there until it expires or an administrator revokes it."),
      );
    }
  }
  if (p.part === "devices") return <Devices leave={leave} />;
  if (p.part === "security") {
    return (
      <View style={{ gap: 24 }}>
        <Group title={t("Username and password")}>
          <Row name={t("Username")} description={username()}>
            <Button
              small
              id="change-username"
              label={t("Change username")}
              press={() => naming.set(true)}
            />
          </Row>
          <Row
            name={t("Change password")}
            description={t("Your other devices sign out. This one stays signed in.")}
          >
            <Button
              small
              id="change-password"
              label={t("Change password")}
              press={() => changing.set(true)}
            />
          </Row>
        </Group>
        <TwoStepGroup />
        <Tokens />
        {naming() ? <ChangeUsername close={() => naming.set(false)} /> : null}
        {changing() ? <ChangePassword close={() => changing.set(false)} /> : null}
      </View>
    );
  }
  const card = (
    <View
      style={[
        row,
        {
          gap: 16,
          padding: 18,
          ...rounding.card,
          backgroundColor: ink.surface,
          ...slab(),
          borderWidth: 1,
          borderColor: ink.rule,
          flexWrap: "wrap",
        },
      ]}
    >
      <View
        style={[center, {
          width: 56,
          height: 56,
          borderRadius: 28,
          borderCurve: curve(),
          backgroundImage: ink.avatar,
        }]}
      >
        <Text style={[type.section, { color: ink.onPrimary }]}>
          {(username() || "?").charAt(0).toUpperCase()}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
        <Text style={[type.section, { numberOfLines: 1 }]}>{username() || t("Signed in")}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {server().replace(/^https?:\/\//, "")}
        </Text>
        {way() !== server()
          ? (
            <Text testID="connected-through" style={[type.meta, { numberOfLines: 1 }]}>
              {t("Connected through {address}", { address: way() })}
            </Text>
          )
          : null}
      </View>
      <View style={[row, { alignSelf: "center", gap: 12 }]}>
        <View style={{ alignSelf: "center" }}>
          <Badge
            id="connection"
            label={link() === "offline" ? t("Server unreachable") : t("Signed in")}
            tone={link() === "offline" ? "fair" : "good"}
          />
        </View>
        <Button
          id="sign-out"
          icon="close"
          label={leaving() ? t("Signing out…") : t("Sign out")}
          disabled={leaving()}
          press={() => void leave()}
        />
      </View>
    </View>
  );
  if (p.part === "account") return card;
  return (
    <View style={{ gap: 24 }}>
      {card}
      <Servers add={() => adding.set(true)} />
      <Access />
      {adding()
        ? (
          <Modal
            form
            label={t("Add a server")}
            title={t("Add a server")}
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

export function ServerPanel(p: { part?: Part }) {
  // Switch views only when the session starts or ends, so typing is kept.
  const session = computed(() => link() === "online" || link() === "offline");
  return (
    <Panel>
      <View style={{ maxWidth: 760, width: "100%" }}>
        <View style={{ gap: 16 }}>
          {link() === "none"
            ? (
              <Text style={[type.body, { maxWidth: 640 }]}>
                {t("Sign in to browse the libraries shared with your account.")}
              </Text>
            )
            : null}
          {farewell() ? <Notice id="sign-out-note" tone="fair" text={farewell()} /> : null}
          {session() ? <SignedIn part={p.part ?? "server"} /> : <SignInForm />}
        </View>
      </View>
    </Panel>
  );
}
