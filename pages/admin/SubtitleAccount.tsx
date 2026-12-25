// Administration › Metadata: the OpenSubtitles account, whether it answers, and how much each person may get.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { plural, span, type Tone } from "./format";
import { Badge, Field, Notice, Pending } from "./parts";

const problems: Record<string, string> = {
  credentials_rejected:
    "OpenSubtitles rejected the sign-in. Check the account's name and password.",
  limited: "OpenSubtitles limits requests right now. Try again in a minute.",
  unavailable: "OpenSubtitles does not answer. Try again later.",
};

function answer(account: admin.SubtitleAccount): [string, Tone] {
  if (!account.configured) return ["This server has no OpenSubtitles account.", "fair"];
  if (!account.working) {
    return [problems[account.error ?? ""] ?? "The OpenSubtitles account does not work.", "poor"];
  }
  const left = account.downloads_left;
  const reset = account.reset_seconds;
  return [
    [
      "The account works.",
      left == null ? "" : plural(left, "download") + " left.",
      left == null || reset == null ? "" : "The count starts again in " + span(reset) + ".",
    ].filter(Boolean).join(" "),
    left === 0 ? "fair" : "good",
  ];
}

function Account(p: { configured: boolean; close: () => void; done: () => void }) {
  const api_key = signal("");
  const username = signal("");
  const password = signal("");
  const busy = signal(false);
  const error = signal("");
  async function run(work: () => Promise<unknown>, said: string) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await work();
      notify(said, { tone: "good" });
      p.done();
      p.close();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  function save() {
    const body = {
      api_key: untracked(api_key).trim(),
      username: untracked(username).trim(),
      password: untracked(password),
    };
    if (!body.api_key || !body.username || !body.password) {
      return error.set("Enter the API key, the user name and the password.");
    }
    void run(() => admin.setSubtitleAccount(body), "Saved the OpenSubtitles account.");
  }
  return (
    <Modal
      form
      label="OpenSubtitles account"
      title="OpenSubtitles"
      closeId="close-subtitle-account"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          The server stores the three encrypted and does not show them again. To change one, enter
          all three.
        </Text>
        <Field
          id="subtitle-api-key"
          label="API key"
          masked
          autoComplete="off"
          value={api_key()}
          change={(v) => api_key.set(v)}
          submit={save}
        />
        <Field
          id="subtitle-username"
          label="User name"
          autoComplete="off"
          value={username()}
          change={(v) => username.set(v)}
          submit={save}
        />
        <Field
          id="subtitle-password"
          label="Password"
          masked
          autoComplete="off"
          value={password()}
          change={(v) => password.set(v)}
          submit={save}
        />
        {error() ? <Notice id="subtitle-account-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {p.configured
            ? (
              <Button
                quiet
                id="subtitle-account-remove"
                label="Remove"
                disabled={busy()}
                press={() =>
                  void run(admin.removeSubtitleAccount, "Removed the OpenSubtitles account.")}
              />
            )
            : null}
          <Button
            quiet
            label="Get a key"
            press={() => void openUrl("https://www.opensubtitles.com/consumers")}
          />
          <Button
            id="subtitle-account-save"
            primary
            label={busy() ? "Saving…" : "Save"}
            disabled={busy()}
            press={save}
          />
        </View>
      </View>
    </Modal>
  );
}

function Share(p: { now: number; done: () => void }) {
  const day = signal(String(p.now));
  const busy = signal(false);
  const error = signal("");
  const wanted = () => /^\d{1,6}$/.test(day().trim()) ? Number(day()) : undefined;
  const dirty = computed(() => wanted() !== p.now);
  async function save() {
    const downloads_per_account_and_day = untracked(wanted);
    if (downloads_per_account_and_day === undefined || downloads_per_account_and_day > 10_000) {
      return error.set("Enter a whole number from 0 to 10,000.");
    }
    busy.set(true);
    error.set("");
    try {
      await admin.limitSubtitles({ downloads_per_account_and_day });
      notify("Saved the limit for subtitles.", { tone: "good" });
      p.done();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <Field
        id="subtitle-day"
        label="Downloads a day for each account"
        value={day()}
        change={(v) => day.set(v)}
        submit={() => void save()}
      />
      <Text style={type.meta}>With 0, only what is there already can be used.</Text>
      {error() ? <Notice id="subtitle-day-error" tone="poor" text={error()} /> : null}
      <View style={row}>
        <Button
          small
          id="subtitle-day-save"
          label={busy() ? "Saving…" : "Save"}
          disabled={busy() || !dirty()}
          press={() => void save()}
        />
      </View>
    </View>
  );
}

export function SubtitleAccount() {
  const state = live(() => admin.subtitleSettings());
  const editing = signal(false);
  const busy = signal(false);
  const said = signal<[string, Tone] | null>(null);
  const again = () => {
    said.set(null);
    void state.refresh();
  };
  // The field starts over only when the settings themselves changed.
  const settings = computed(() => state.data() ? JSON.stringify([state.data()]) : "");
  async function check() {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      said.set(answer(await admin.subtitleAccount()));
    } catch (e) {
      said.set([describe(e), "poor"]);
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 16 }}>
      <Pending live={state} id="subtitle-settings" what="subtitle account" />
      <Each of={settings() ? [state.data()!] : []} key={() => settings()}>
        {(now) => (
          <View style={{ gap: 18 }}>
            <Group>
              <Row
                id="subtitle-service"
                name="OpenSubtitles"
                description="One account downloads the subtitles for everyone."
              >
                <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                  <Badge
                    label={now().configured ? "Set up" : "No account"}
                    tone={now().configured ? "good" : "quiet"}
                  />
                  {now().configured
                    ? (
                      <Button
                        small
                        quiet
                        id="check-subtitle-account"
                        label={busy() ? "Checking…" : "Check the account"}
                        disabled={busy()}
                        press={() => void check()}
                      />
                    )
                    : null}
                  <Button
                    small
                    id="subtitle-account-edit"
                    label={now().configured ? "Change account" : "Add account"}
                    press={() => editing.set(true)}
                  />
                </View>
              </Row>
            </Group>
            {said() ? <Notice id="subtitle-account" text={said()![0]} tone={said()![1]} /> : null}
            <Share now={now().downloads_per_account_and_day} done={again} />
          </View>
        )}
      </Each>
      {editing()
        ? (
          <Account
            configured={!!state.data()?.configured}
            close={() => editing.set(false)}
            done={again}
          />
        )
        : null}
    </View>
  );
}
