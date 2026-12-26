// Settings › Import and export › Plex: sign in on Plex's own page, then choose one of the servers there.
import { cleanup, computed, openUrl, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { failure } from "../../api/client";
import {
  choosePlexServer,
  type FoundServer,
  plexCode,
  plexReason,
  plexSignIn,
  type SignIn,
  signInToPlex,
} from "../../api/imports";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { ink, rounding, row, type } from "../../theme";
import { Notice } from "../admin/parts";

/** Why a chosen server is not connected. */
const refusal = (code?: string | null) =>
  code === "token_refused"
    ? t("This server refuses the Plex account. Choose another server, or use another account.")
    : plexCode(code);
const about = (s: FoundServer) =>
  s.reason ? plexCode(s.reason) : [
    s.owned
      ? t("Your server")
      : s.owner
      ? t("Shared by {owner}", { owner: s.owner })
      : t("Shared with you"),
    s.local ? t("On this network") : s.home ? t("At home") : t("Remote"),
    s.known ? t("Already added here") : "",
    s.online ? "" : t("Seems to be off"),
  ].filter(Boolean).join("  ·  ");

function Server(p: { server: FoundServer; disabled: boolean; press: () => void }) {
  return (
    <Tap
      depth="raised"
      id={"plex-found-" + p.server.machine_id}
      label={p.server.name}
      about={about(p.server)}
      disabled={p.disabled || !!p.server.reason}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[row, {
        gap: 14,
        minHeight: 58,
        paddingHorizontal: 14,
        paddingVertical: 8,
        ...rounding.button,
        backgroundColor: ink.surface,
      }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={[type.label, {
            numberOfLines: 1,
            color: p.server.reason ? ink.muted : ink.text,
          }]}
        >
          {p.server.name}
        </Text>
        <Text style={[type.meta, { numberOfLines: 2 }]}>{about(p.server)}</Text>
      </View>
      {p.server.reason ? null : <Icon name="right" size={14} color={ink.muted} />}
    </Tap>
  );
}

/** Opens Plex in the browser, waits until the person allowed Heya there, then offers their servers. */
export function PlexSignIn(p: { close: () => void; done: () => void }) {
  const asked = signal<SignIn | null>(null);
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });
  const state = computed(() => asked()?.state);
  const waiting = computed(() => state() === "waiting");
  const choosing = computed(() => state() === "choose" || state() === "connecting");
  const connecting = computed(() => state() === "connecting" || busy());
  const servers = computed(() => asked()?.servers ?? []);

  function follow(now: SignIn) {
    asked.set(now);
    error.set("");
    clearTimeout(timer);
    switch (now.state) {
      case "waiting":
      case "connecting":
        timer = setTimeout(() => void look(now.id), now.state === "waiting" ? 2000 : 1000);
        return;
      case "choose":
        return error.set(refusal(now.error));
      case "done":
        p.done();
        return p.close();
      case "expired":
        return error.set(t("The code is no longer valid. Get a new one."));
      default:
        error.set(plexCode(now.error) || t("The sign-in did not work. Get a new code."));
    }
  }
  async function look(id: string) {
    try {
      const now = await plexSignIn(id);
      if (alive && untracked(asked)?.id === id) follow(now);
    } catch (e) {
      if (!alive || untracked(asked)?.id !== id) return;
      error.set(plexReason(e));
      // The server forgets a sign-in when it restarts.
      if (failure(e).status === 404) return asked.set(null);
      timer = setTimeout(() => void look(id), 2000);
    }
  }
  async function begin(work: () => Promise<SignIn>) {
    if (untracked(busy)) return;
    clearTimeout(timer);
    busy.set(true);
    error.set("");
    try {
      const now = await work();
      if (alive) follow(now);
      return now;
    } catch (e) {
      if (!alive) return;
      error.set(plexReason(e));
      if (failure(e).status === 404) asked.set(null);
    } finally {
      busy.set(false);
    }
  }
  async function start() {
    const now = await begin(signInToPlex);
    if (now && alive) await openUrl(now.url).catch(() => {});
  }
  const choose = (machine: string) =>
    void begin(() => choosePlexServer(untracked(asked)!.id, machine));
  const words = () =>
    choosing()
      ? servers().length
        ? connecting()
          ? t("Connecting to the server…")
          : t("Choose the server to bring things from.")
        : t(
          "This Plex account reaches no server. Sign in with another account, or share a server with this one in Plex.",
        )
      : waiting()
      ? t("Sign in on the Plex page that opened in your browser. This window goes on by itself.")
      : t(
        "Plex opens in your browser and asks you to sign in. Heya never sees your Plex password.",
      );
  return (
    <Modal
      label={t("Sign in with Plex")}
      title={choosing() && servers().length ? t("Choose your server") : t("Sign in with Plex")}
      closeId="close-plex-connect"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text testID="plex-connect-words" style={type.body}>{words()}</Text>
        {waiting()
          ? (
            <View style={{ gap: 6 }}>
              <Text style={type.meta}>{t("If Plex asks for a code, enter this one:")}</Text>
              <Text
                testID="plex-code"
                style={[type.mono, { fontSize: 28, letterSpacing: 6, color: ink.text }]}
              >
                {asked()?.code ?? ""}
              </Text>
            </View>
          )
          : null}
        {error() ? <Notice id="plex-connect-error" tone="poor" text={error()} /> : null}
        {choosing()
          ? (
            <View style={{ gap: 8 }}>
              <Each of={servers()} key={(s) => s.machine_id}>
                {(s) => (
                  <Server
                    server={s()}
                    disabled={connecting()}
                    press={() => choose(untracked(s).machine_id)}
                  />
                )}
              </Each>
            </View>
          )
          : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {choosing()
            ? (
              <Button
                small
                quiet
                id="plex-other"
                label={t("Use another Plex account")}
                disabled={connecting()}
                press={() => void start()}
              />
            )
            : waiting()
            ? (
              <Button
                id="plex-open"
                label={t("Open the page again")}
                press={() => void openUrl(untracked(asked)!.url)}
              />
            )
            : (
              <Button
                id="plex-continue"
                primary
                label={busy() ? t("One moment…") : asked() ? t("Get a new code") : t("Open Plex")}
                disabled={busy()}
                press={() => void start()}
              />
            )}
        </View>
      </View>
    </Modal>
  );
}
