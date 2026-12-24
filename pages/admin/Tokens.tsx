// API tokens in Settings › Server: a script or another app signs in with one
// in place of a password. The server shows the secret once, when it is made.
import { Clipboard, signal, Text, untracked, View } from "nsh";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { type ApiToken, createToken, listTokens, revokeToken } from "../../api/sessions";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { longDate } from "../../library";
import { ink, radius, row, type } from "../../theme";
import { Group, Row, Segments } from "../settings/controls";
import { when } from "./format";
import { confirmation, Field, Notice, Pending } from "./parts";

const lifetimes: Record<string, number | undefined> = {
  "30 days": 30,
  "A year": 365,
  "No end": undefined,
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
    if (!wanted) return error.set("Name the token after the app or script that uses it.");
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
    const denied = await Clipboard.writeText(untracked(secret)).then(() => false, () => true);
    if (denied) error.set("The clipboard refused the token. Select it and copy it by hand.");
    else notify("The token is on the clipboard.", { tone: "good" });
  }
  return (
    <Modal
      form
      label="Create API token"
      title={secret() ? "Copy your token" : "Create API token"}
      closeId="close-token"
      close={close}
    >
      <View style={{ gap: 16 }}>
        {secret()
          ? (
            <>
              <Text style={type.body}>
                Copy it now. The server keeps only a fingerprint and cannot show it again.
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
                Send it as “Authorization: Bearer” followed by the token.
              </Text>
            </>
          )
          : (
            <>
              <Field
                id="token-name"
                label="Name"
                value={name()}
                change={(v) => name.set(v)}
                placeholder="For example, Home automation"
                submit={() => void save()}
              />
              <View style={{ gap: 7 }}>
                <Text style={[type.mono, { fontSize: 10.5 }]}>WORKS FOR</Text>
                <Segments
                  name="Works for"
                  id="token-lasts"
                  options={Object.keys(lifetimes)}
                  value={lasts()}
                  choose={(v) => lasts.set(v)}
                />
              </View>
              <Text style={type.meta}>
                A token can do what you can, except manage accounts, passwords, sign-ins and tokens.
              </Text>
            </>
          )}
        {error() ? <Notice id="token-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          {secret()
            ? (
              <>
                <Button id="token-done" quiet label="Done" press={close} />
                <Button id="token-copy" primary label="Copy token" press={() => void copy()} />
              </>
            )
            : (
              <>
                <Button quiet label="Cancel" press={close} />
                <Button
                  id="token-save"
                  primary
                  label={busy() ? "Creating…" : "Create token"}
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
      <Pending live={tokens} id="tokens" what="API tokens" />
      {tokens.data()
        ? (
          <Group
            title="API tokens"
            note={tokens.data()!.length ? String(tokens.data()!.length) : undefined}
            footer="For scripts and other apps that use your account without your password."
          >
            <Each of={tokens.data()!} key={(t) => t.id}>
              {(t) => (
                <Row
                  id={"token-" + t().id}
                  name={t().name}
                  description={[
                    t().last_used_at ? "Last used " + when(t().last_used_at) : "Never used",
                    t().expires_at
                      ? "Ends " + longDate(t().expires_at!.slice(0, 10))
                      : "Does not end",
                  ].join("  ·  ")}
                >
                  <Button
                    small
                    id={"token-revoke-" + t().id}
                    label="Revoke"
                    about={t().name}
                    press={() => {
                      const { id, name } = untracked(t);
                      ask.ask({
                        title: "Revoke " + name,
                        text: "Revoke the token “" + name +
                          "”? Whatever uses it loses access at once. This cannot be undone.",
                        action: "Revoke token",
                        run: async () => {
                          await revokeToken(id);
                          tokens.set((untracked(tokens.data) ?? []).filter((x) => x.id !== id));
                          notify("Revoked " + name + ".", { tone: "good" });
                        },
                      });
                    }}
                  />
                </Row>
              )}
            </Each>
            <Row
              name={tokens.data()!.length ? "Another app" : "No tokens yet"}
              description="Give each app its own token, so you can revoke one without the others."
            >
              <Button small id="token-create" label="Create" press={() => making.set(true)} />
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
