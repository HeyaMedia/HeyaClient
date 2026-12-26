// Administration › Metadata: the OpenSubtitles account, whether it answers, and how much each person may get.
import { computed, signal, Text, untracked, View } from "nsh";
import { later, plural, said, t, tx } from "../../i18n";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { span, type Tone } from "./format";
import { SecretDialog } from "./SecretDialog";
import { Badge, Field, Notice, Pending } from "./parts";

const problems: Record<string, string> = {
  credentials_rejected: later(
    "OpenSubtitles rejected the sign-in. Check the account's name and password.",
  ),
  limited: later("OpenSubtitles limits requests right now. Try again in a minute."),
  unavailable: later("OpenSubtitles does not answer. Try again later."),
};

function answer(account: admin.SubtitleAccount): [string, Tone] {
  if (!account.configured) return [t("This server has no OpenSubtitles account."), "fair"];
  if (!account.working) {
    return [
      said(problems[account.error ?? ""]) ?? t("The OpenSubtitles account does not work."),
      "poor",
    ];
  }
  const left = account.downloads_left;
  const reset = account.reset_seconds;
  return [
    [
      t("The account works."),
      left == null ? "" : plural(left, "{n} download left.", "{n} downloads left."),
      left == null || reset == null
        ? ""
        : t("The count starts again in {reset}.", { reset: span(reset) }),
    ].filter(Boolean).join(" "),
    left === 0 ? "fair" : "good",
  ];
}

function Account(p: { configured: boolean; close: () => void; done: () => void }) {
  return (
    <SecretDialog
      id="subtitle-account"
      label={t("OpenSubtitles account")}
      title="OpenSubtitles"
      about={t(
        "The server stores the three encrypted and does not show them again. To change one, enter all three.",
      )}
      fields={[
        { key: "api_key", id: "subtitle-api-key", label: t("API key") },
        { key: "username", id: "subtitle-username", label: t("User name"), plain: true },
        { key: "password", id: "subtitle-password", label: t("Password"), exact: true },
      ]}
      missing={t("Enter the API key, the user name and the password.")}
      save={admin.setSubtitleAccount}
      saved={t("Saved the OpenSubtitles account.")}
      remove={p.configured ? admin.removeSubtitleAccount : undefined}
      removed={t("Removed the OpenSubtitles account.")}
      get={{ label: t("Get a key"), url: "https://www.opensubtitles.com/consumers" }}
      close={p.close}
      done={p.done}
    />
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
      return error.set(t("Enter a whole number from 0 to 10,000."));
    }
    busy.set(true);
    error.set("");
    try {
      await admin.limitSubtitles({ downloads_per_account_and_day });
      notify(t("Saved the limit for subtitles."), { tone: "good" });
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
        label={t("Downloads a day for each account")}
        value={day()}
        change={(v) => day.set(v)}
        submit={() => void save()}
      />
      <Text style={type.meta}>{t("With 0, only what is there already can be used.")}</Text>
      {error() ? <Notice id="subtitle-day-error" tone="poor" text={error()} /> : null}
      <View style={row}>
        <Button
          small
          id="subtitle-day-save"
          label={busy() ? t("Saving…") : t("Save")}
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
      <Pending live={state} id="subtitle-settings" what={t("subtitle account")} />
      <Each of={settings() ? [state.data()!] : []} key={() => settings()}>
        {(now) => (
          <View style={{ gap: 18 }}>
            <Group>
              <Row
                id="subtitle-service"
                name="OpenSubtitles"
                description={t("One account downloads the subtitles for everyone.")}
              >
                <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                  <Badge
                    label={now().configured
                      ? tx("a badge: the account is entered", "Set up")
                      : t("No account")}
                    tone={now().configured ? "good" : "quiet"}
                  />
                  {now().configured
                    ? (
                      <Button
                        small
                        quiet
                        id="check-subtitle-account"
                        label={busy() ? t("Checking…") : t("Check the account")}
                        disabled={busy()}
                        press={() => void check()}
                      />
                    )
                    : null}
                  <Button
                    small
                    id="subtitle-account-edit"
                    label={now().configured ? t("Change account") : t("Add account")}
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
