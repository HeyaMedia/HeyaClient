// API tokens in Settings › Server: a script or another app signs in with one
// in place of a password. The server shows the secret once, when it is made.
import { signal, Text, untracked, View } from "nsh";
import { capitals, later, t } from "../../i18n";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { type ApiToken, createToken, listTokens, revokeToken } from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { copyText, notify } from "../../components/Toast";
import { longDate } from "../../library";
import { ink, rounding, row, slab, type } from "../../theme";
import { AiApps, mcpAddress, mcpStatus, mcpWorks, Setup } from "../settings/AiApps";
import { Group, Row, Segments } from "../settings/controls";
import { when } from "./format";
import { confirmation, Field, Notice, Pending } from "./parts";

const lifetimes: Record<string, number | undefined> = {
  [later("30 days")]: 30,
  [later("A year")]: 365,
  [later("No end")]: undefined,
};

const readOnly = later("Read only");
const mayChange = later("Read and change");

/** `close` gets the token that was made. The list behind the dialog changes only then. */
function Create(p: {
  /** For an AI app, which gets its setup instead of the bare token. */
  address?: string;
  /** Whether the server knows tokens that may only read. */
  limits: boolean;
  close: (made?: ApiToken) => void;
}) {
  let made: ApiToken | undefined;
  const close = () => p.close(made);
  const name = signal("");
  const lasts = signal("A year");
  const access = signal<string>(readOnly);
  const busy = signal(false);
  const error = signal("");
  const secret = signal("");
  async function save() {
    if (untracked(busy)) return;
    const wanted = untracked(name).trim();
    if (!wanted) return error.set(t("Name the token after the app or script that uses it."));
    busy.set(true);
    error.set("");
    try {
      const { token, ...rest } = await createToken(
        wanted,
        lifetimes[untracked(lasts)],
        p.limits ? untracked(access) === readOnly : undefined,
      );
      made = rest;
      secret.set(token);
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  async function copy() {
    if (!await copyText(untracked(secret), t("The token is on the clipboard."))) {
      error.set(t("The clipboard refused the token. Select it and copy it by hand."));
    }
  }
  return (
    <Modal
      form
      label={t("Create API token")}
      title={secret() ? t("Copy your token") : t("Create API token")}
      closeId="close-token"
      close={close}
    >
      <View style={{ gap: 16 }}>
        {secret()
          ? (
            <>
              <Text style={type.body}>
                {t("Copy it now. Heya cannot show it again.")}
              </Text>
              <View
                style={{
                  padding: 14,
                  ...rounding.button,
                  backgroundColor: ink.surface,
                  ...slab(),
                  borderWidth: 1,
                  borderColor: ink.rule,
                }}
              >
                <Text
                  testID="token-secret"
                  style={[type.mono, { color: ink.text, userSelect: "text" }]}
                >
                  {secret()}
                </Text>
              </View>
              {p.address ? <Setup address={p.address} token={secret()} /> : (
                <Text style={type.meta}>
                  {t("Send it as “Authorization: Bearer” followed by the token.")}
                </Text>
              )}
            </>
          )
          : (
            <>
              <Field
                id="token-name"
                label={t("Name")}
                value={name()}
                change={(v) => name.set(v)}
                placeholder={p.address ? "Claude Code" : t("For example, Home automation")}
                submit={() => void save()}
              />
              <View style={{ gap: 7 }}>
                <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(t("Works for"))}</Text>
                <Segments
                  name={t("Works for")}
                  id="token-lasts"
                  options={Object.keys(lifetimes)}
                  value={lasts()}
                  choose={(v) => lasts.set(v)}
                />
              </View>
              {p.limits
                ? (
                  <View style={{ gap: 7 }}>
                    <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(t("May"))}</Text>
                    <Segments
                      name={t("What the token may do")}
                      id="token-access"
                      options={[readOnly, mayChange]}
                      value={access()}
                      choose={(v) => access.set(v)}
                    />
                  </View>
                )
                : null}
              <Text style={type.meta}>
                {p.limits && access() === readOnly
                  ? t("It can look at what you can see, and change nothing.")
                  : t(
                    "A token can do what you can, except manage accounts, passwords, sign-ins and tokens.",
                  )}
              </Text>
            </>
          )}
        {error() ? <Notice id="token-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          {secret()
            ? (
              <>
                <Button id="token-done" quiet label={t("Done")} press={close} />
                <Button id="token-copy" primary label={t("Copy token")} press={() => void copy()} />
              </>
            )
            : (
              <>
                <Button quiet label={t("Cancel")} press={close} />
                <Button
                  id="token-save"
                  primary
                  label={busy() ? t("Creating…") : t("Create token")}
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

export function Tokens() {
  const tokens = live(() => listTokens());
  const making = signal<"" | "script" | "app">("");
  const mcp = mcpStatus();
  const ask = confirmation();
  return (
    <>
      <AiApps status={mcp} connect={() => making.set("app")} />
      <Pending live={tokens} id="tokens" what={t("API tokens")} />
      {tokens.data()
        ? (
          <Group
            title={t("API tokens")}
            note={tokens.data()!.length ? String(tokens.data()!.length) : undefined}
            footer={t("For scripts and other apps that use your account without your password.")}
          >
            <Each of={tokens.data()!} key={(item) => item.id}>
              {(item) => (
                <Row
                  id={"token-" + item().id}
                  name={item().name}
                  description={[
                    item().last_used_at
                      ? t("Last used {lastUsedAt}", { lastUsedAt: when(item().last_used_at) })
                      : t("Never used"),
                    item().expires_at
                      ? t("Ends {expiresAt}", {
                        expiresAt: longDate(item().expires_at!.slice(0, 10)),
                      })
                      : t("Does not end"),
                    item().app,
                    item().read_only ? t("Read only") : "",
                  ].filter(Boolean).join("  ·  ")}
                >
                  <Button
                    small
                    id={"token-revoke-" + item().id}
                    label={t("Revoke")}
                    about={item().name}
                    press={() => {
                      const { id, name } = untracked(item);
                      ask.ask({
                        title: t("Revoke {name}", { name }),
                        text: t(
                          "Revoke the token “{name}”? Whatever uses it loses access at once. This cannot be undone.",
                          { name },
                        ),
                        action: t("Revoke token"),
                        run: async () => {
                          await revokeToken(id);
                          tokens.set((untracked(tokens.data) ?? []).filter((x) => x.id !== id));
                          notify(t("Revoked {name}.", { name }), { tone: "good" });
                        },
                      });
                    }}
                  />
                </Row>
              )}
            </Each>
            <Row
              name={tokens.data()!.length ? t("Another app") : t("No tokens yet")}
              description={t(
                "Give each app its own token, so you can revoke one without the others.",
              )}
            >
              <Button
                small
                id="token-create"
                label={t("Create")}
                press={() => making.set("script")}
              />
            </Row>
          </Group>
        )
        : null}
      {making()
        ? (
          <Create
            address={untracked(making) === "app" && mcpWorks(untracked(mcp.data))
              ? mcpAddress(untracked(mcp.data)!)
              : undefined}
            limits={!!untracked(mcp.data)}
            close={(made) => {
              making.set("");
              if (made) tokens.set([made, ...(untracked(tokens.data) ?? [])]);
            }}
          />
        )
        : null}
      {ask.view()}
    </>
  );
}
