// Profile › Security: two-step sign-in and the name of the account. The secret
// of the setup and the recovery codes live only in the open dialog.
import { cleanup, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { describe, renamed, server, username } from "../../api/client";
import { live } from "../../api/live";
import {
  changeUsername,
  confirmTwoStep,
  endTwoStep,
  newRecoveryCodes,
  startTwoStep,
  twoStep,
} from "../../api/sessions";
import type { Schema } from "../../api/client";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { QrCode } from "../../components/QrCode";
import { copyText, notify } from "../../components/Toast";
import { ink, row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { when } from "./format";
import { Badge, Field, Notice, Pending } from "./parts";

/** Runs one request at a time and keeps what went wrong. */
function attempt() {
  const busy = signal(false);
  const error = signal("");
  return {
    busy,
    error,
    async run(work: () => Promise<void>) {
      if (untracked(busy)) return;
      busy.set(true);
      error.set("");
      try {
        await work();
      } catch (e) {
        error.set(describe(e));
      } finally {
        busy.set(false);
      }
    },
  };
}

const monospace = { fontFamily: type.mono.fontFamily, userSelect: "text" as const };
const clipboardRefused = () => t("The clipboard refused the text. Select it and copy it by hand.");

function RecoveryCodes(p: { codes: string[]; close: () => void }) {
  const error = signal("");
  async function copy() {
    const name = ["Heya", untracked(username), untracked(server)].join(", ");
    const text = [name, ...p.codes].join("\n");
    if (!await copyText(text, t("Recovery codes copied."))) error.set(clipboardRefused());
  }
  return (
    <View style={{ gap: 16 }}>
      <Text style={type.body}>
        {t(
          "Keep these codes somewhere safe, but not only on your phone. Each one signs you in once when you do not have it. They show only now.",
        )}
      </Text>
      <View testID="recovery-codes" style={{ gap: 6 }}>
        {p.codes.map((code) => (
          <Text style={[type.body, monospace, { color: ink.text }]}>{code}</Text>
        ))}
      </View>
      {error() ? <Notice id="recovery-error" tone="poor" text={error()} /> : null}
      <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
        <Button id="recovery-copy" label={t("Copy all")} press={() => void copy()} />
        <Button id="recovery-done" primary label={t("I saved them")} press={p.close} />
      </View>
    </View>
  );
}

/** Password, then the code to scan, then the recovery codes. */
function Setup(p: { close: () => void; changed: () => void }) {
  const password = signal("");
  const code = signal("");
  const setup = signal<Schema["TwoStepSetup"] | null>(null);
  const codes = signal<string[] | null>(null);
  const step = attempt();
  cleanup(() => {
    setup.set(null);
    codes.set(null);
  });
  const start = () =>
    step.run(async () => {
      setup.set(await startTwoStep(untracked(password)));
      password.set("");
    });
  const confirm = () =>
    step.run(async () => {
      codes.set((await confirmTwoStep(untracked(code).trim())).recovery_codes);
      p.changed();
    });
  async function copy() {
    if (!await copyText(untracked(setup)!.secret, t("Key copied."))) {
      step.error.set(clipboardRefused());
    }
  }
  return (
    <Modal
      form
      label={t("Two-step sign-in")}
      title={codes() ? t("Two-step sign-in is on") : t("Two-step sign-in")}
      closeId="close-two-step"
      close={p.close}
    >
      <View>
        {codes() ? <RecoveryCodes codes={codes()!} close={p.close} /> : (
          <View style={{ gap: 16 }}>
            {setup()
              ? (
                <>
                  <Text style={type.body}>
                    {t(
                      "Scan this with an authenticator app, such as 1Password. Then type the six digits that it shows.",
                    )}
                  </Text>
                  <View style={{ alignItems: "center" }}>
                    <QrCode id="two-step-qr" text={setup()!.uri} size={208} />
                  </View>
                  <View style={[row, { gap: 12 }]}>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={type.meta}>{t("Or type this key into the app")}</Text>
                      <Text testID="two-step-key" style={[type.body, monospace]}>
                        {setup()!.secret.replace(/(.{4})(?=.)/g, "$1 ")}
                      </Text>
                    </View>
                    <Button
                      small
                      id="two-step-copy"
                      label={t("Copy")}
                      about={t("Key")}
                      press={() => void copy()}
                    />
                  </View>
                  <Field
                    id="two-step-code"
                    focus
                    label={t("Code from your authenticator app")}
                    value={code()}
                    change={(v) => code.set(v)}
                    autoComplete="off"
                    submit={() => void confirm()}
                  />
                </>
              )
              : (
                <>
                  <Text style={type.body}>
                    {t(
                      "After your password, Heya then asks for a code from an app on your phone. Devices that are signed in stay signed in, and signing in a television with a code works as before.",
                    )}
                  </Text>
                  <Field
                    id="two-step-password"
                    label={t("Current password")}
                    value={password()}
                    change={(v) => password.set(v)}
                    masked
                    autoComplete="current-password"
                    submit={() => void start()}
                  />
                </>
              )}
            {step.error() ? <Notice id="two-step-error" tone="poor" text={step.error()} /> : null}
            <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
              <Button quiet label={t("Cancel")} press={p.close} />
              <Button
                id="two-step-next"
                primary
                label={setup() ? t("Turn on") : t("Continue")}
                disabled={step.busy() || !(setup() ? code() : password()).trim()}
                press={() => void (untracked(setup) ? confirm() : start())}
              />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

/** Turning it off, or making new recovery codes, needs the password and a code. */
function Prove(p: { off: boolean; close: () => void; changed: () => void }) {
  const password = signal("");
  const code = signal("");
  const codes = signal<string[] | null>(null);
  const step = attempt();
  const title = () => p.off ? t("Turn off two-step sign-in") : t("New recovery codes");
  const go = () =>
    step.run(async () => {
      const typed = [untracked(password), untracked(code).trim()] as const;
      if (p.off) {
        await endTwoStep(...typed);
        notify(t("Two-step sign-in is off."), { tone: "good" });
        p.changed();
        p.close();
      } else {
        codes.set((await newRecoveryCodes(...typed)).recovery_codes);
        p.changed();
      }
    });
  return (
    <Modal form label={title()} title={title()} closeId="close-prove" close={p.close}>
      <View>
        {codes() ? <RecoveryCodes codes={codes()!} close={p.close} /> : (
          <View style={{ gap: 14 }}>
            <Text style={type.body}>
              {p.off
                ? t("Your password alone then signs in to your account.")
                : t("The codes that you have now stop working.")}
            </Text>
            <Field
              id="prove-password"
              label={t("Current password")}
              value={password()}
              change={(v) => password.set(v)}
              masked
              autoComplete="current-password"
            />
            <Field
              id="prove-code"
              label={t("Code from your authenticator app")}
              value={code()}
              change={(v) => code.set(v)}
              autoComplete="off"
              hint={t("Without your phone, use one of your recovery codes.")}
              submit={() => void go()}
            />
            {step.error() ? <Notice id="prove-error" tone="poor" text={step.error()} /> : null}
            <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
              <Button quiet label={t("Cancel")} press={p.close} />
              <Button
                id="prove-save"
                primary
                label={p.off ? t("Turn off") : t("Make new codes")}
                disabled={step.busy() || !password() || !code().trim()}
                press={() => void go()}
              />
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}

export function TwoStepGroup() {
  const state = live(twoStep);
  const open = signal<"setup" | "off" | "codes" | null>(null);
  const close = () => open.set(null);
  const changed = () => void state.refresh();
  return (
    <View>
      <Pending live={state} id="two-step" what={t("two-step sign-in")} />
      {state.data()
        ? (
          <Group
            title={t("Two-step sign-in")}
            footer={t("Signing in with a code, music apps and API tokens do not need it.")}
          >
            <Row
              id="two-step"
              name={t("Code after the password")}
              description={state.data()!.enabled
                ? t("On since {date}", { date: when(state.data()!.since) })
                : t("Protects your account when somebody learns your password.")}
            >
              <View style={[row, { gap: 10 }]}>
                {state.data()!.enabled
                  ? <Badge id="two-step-on" label={t("On")} tone="good" />
                  : null}
                <Button
                  small
                  id={state.data()!.enabled ? "two-step-off" : "two-step-setup"}
                  label={state.data()!.enabled ? t("Turn off") : t("Set up")}
                  press={() => open.set(untracked(state.data)!.enabled ? "off" : "setup")}
                />
              </View>
            </Row>
            {state.data()!.enabled
              ? (
                <Row
                  id="recovery"
                  name={t("Recovery codes")}
                  description={t("{n} of 10 left. Each one signs you in once without your phone.", {
                    n: state.data()!.recovery_codes_left,
                  })}
                >
                  <Button
                    small
                    id="recovery-new"
                    label={t("Make new codes")}
                    press={() => open.set("codes")}
                  />
                </Row>
              )
              : null}
          </Group>
        )
        : null}
      {open() === "setup"
        ? <Setup close={close} changed={changed} />
        : open()
        ? <Prove off={open() === "off"} close={close} changed={changed} />
        : null}
    </View>
  );
}

/** Another name for the signed-in account. */
export function ChangeUsername(p: { close: () => void }) {
  const name = signal(untracked(username));
  const password = signal("");
  const step = attempt();
  const save = () =>
    step.run(async () => {
      const next = untracked(name).trim();
      await changeUsername(next, untracked(password));
      await renamed(next);
      notify(t("The account is now called {name}.", { name: next }), { tone: "good" });
      p.close();
    });
  return (
    <Modal
      form
      label={t("Change username")}
      title={t("Change username")}
      closeId="close-username"
      close={p.close}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="username-new"
          label={t("New username")}
          value={name()}
          change={(v) => name.set(v)}
          autoComplete="off"
        />
        <Field
          id="username-password"
          label={t("Current password")}
          value={password()}
          change={(v) => password.set(v)}
          masked
          autoComplete="current-password"
          submit={() => void save()}
        />
        <Text style={type.meta}>
          {t("Signed-in devices stay signed in. The next sign-in needs the new name.")}
        </Text>
        {step.error() ? <Notice id="username-error" tone="poor" text={step.error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="username-save"
            primary
            label={step.busy() ? t("Saving…") : t("Change username")}
            disabled={step.busy() || !name().trim() || !password()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}
