// API tokens in Settings › Server: a script or another app signs in with one
// in place of a password. The server shows the secret once, when it is made.
import { signal, Text, untracked, View } from "nsh";
import { capitals, later, said, t } from "../../i18n";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { type ApiToken, createToken, listTokens, revokeToken } from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { copyText, notify } from "../../components/Toast";
import { longDate } from "../../library";
import { ink, radius, row, type } from "../../theme";
import { Group, Row, Segments } from "../settings/controls";
import { when } from "./format";
import { confirmation, Field, Notice, Pending } from "./parts";

const lifetimes: Record<string, number | undefined> = {
  [later("30 days")]: 30,
  [later("A year")]: 365,
  [later("No end")]: undefined,
};

/** `close` gets the token that was made. The list behind the dialog changes only then. */
function Create(p: { close: (made?: ApiToken) => void }) {
  let made: ApiToken | undefined;
  const close = () => p.close(made);
  const name = signal("");
  const lasts = signal("A year");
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
      const { token, ...rest } = await createToken(wanted, lifetimes[untracked(lasts)]);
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
                {t("Copy it now. The server keeps only a fingerprint and cannot show it again.")}
              </Text>
              <View
                style={{
                  padding: 14,
                  borderRadius: radius.button,
                  backgroundColor: ink.surface,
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
              <Text style={type.meta}>
                {t("Send it as “Authorization: Bearer” followed by the token.")}
              </Text>
            </>
          )
          : (
            <>
              <Field
                id="token-name"
                label={t("Name")}
                value={name()}
                change={(v) => name.set(v)}
                placeholder={t("For example, Home automation")}
                submit={() => void save()}
              />
              <View style={{ gap: 7 }}>
                <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(t("Works for"))}</Text>
                <Segments
                  name={t("Works for")}
                  id="token-lasts"
                  options={Object.keys(lifetimes).map((name) => said(name))}
                  value={said(lasts())}
                  choose={(v) =>
                    lasts.set(Object.keys(lifetimes).find((name) => said(name) === v)!)}
                />
              </View>
              <Text style={type.meta}>
                {t(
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
  const making = signal(false);
  const ask = confirmation();
  return (
    <>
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
                  ].join("  ·  ")}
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
              <Button small id="token-create" label={t("Create")} press={() => making.set(true)} />
            </Row>
          </Group>
        )
        : null}
      {making()
        ? (
          <Create
            close={(made) => {
              making.set(false);
              if (made) tokens.set([made, ...(untracked(tokens.data) ?? [])]);
            }}
          />
        )
        : null}
      {ask.view()}
    </>
  );
}
