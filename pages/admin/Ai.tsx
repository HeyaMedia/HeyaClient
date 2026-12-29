// Administration › AI: the provider and its key, what a month may cost, a model for each task, AI
// apps, and the way to who may use it. What a person chooses is in Settings › AI.
import { computed, signal, Text, untracked, View } from "nsh";
import { later, said, sentences, t } from "../../i18n";
import {
  aiModels,
  type AiSettings,
  aiSettings,
  type AiTask,
  removeAiKey,
  setAi,
  setAiKey,
  testAi,
} from "../../api/ai";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { notify } from "../../components/Toast";
import { longDate } from "../../library";
import { openSection } from "../../store";
import { ink, row, type } from "../../theme";
import { Group, Row, SwitchChoice } from "../settings/controls";
import { amount, ChooseModel, dollars, foundBy, same, typed } from "./AiModel";
import { AllowAiApps } from "./CompatibleApps";
import { type Tone } from "./format";
import { ChooseVoice, HostVoices } from "./HostVoices";
import { SecretDialog } from "./SecretDialog";
import { Badge, Field, Notice, outcome, Panel, Pending } from "./parts";

const openAi = "https://api.openai.com/v1";
const states = (): Record<string, [string, Tone]> => ({
  ready: [t("Ready"), "good"],
  off: [t("Off"), "quiet"],
  no_key: [t("No key"), "quiet"],
  key_refused: [t("Key refused"), "poor"],
  no_credit: [t("No credit"), "poor"],
  limit_reached: [t("Limit reached"), "fair"],
  waiting: [t("Waiting"), "fair"],
});
const tasks: Record<string, string> = {
  assistant: later("Assistant"),
  titles: later("Find a movie or show from a description"),
  tonight: later("Tonight"),
  recap: later("Previously on…"),
  covers: later("Covers for playlists"),
  host: later("Radio host"),
  host_words: later("Words of the radio host"),
  tidy: later("Suggest matches for titles that wait"),
};
const nameOf = (task: AiTask) => tasks[task.name] ? said(tasks[task.name]!) : task.title;

/** The provider's address and what a month may cost. */
function Provider(p: { settings: AiSettings; done: () => void }) {
  const before = p.settings;
  const address = signal(before.address);
  const limit = signal(typed(before.cents_per_month));
  const busy = signal(false);
  const error = signal("");
  const moved = computed(() => address().trim() !== before.address);
  const cents = () => {
    const value = amount(limit());
    return value === undefined ? undefined : Math.round(value * 100);
  };
  const dirty = computed(() => moved() || cents() !== before.cents_per_month);
  async function save() {
    const cents_per_month = untracked(cents);
    if (cents_per_month === undefined) {
      return error.set(t("Enter the limit as an amount, such as 5 or 7.50."));
    }
    busy.set(true);
    error.set("");
    try {
      await setAi({ on: before.on, address: untracked(address).trim(), cents_per_month });
      notify(t("Saved the AI settings."), { tone: "good" });
      p.done();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
        <Field
          id="ai-limit"
          label={t("Most to spend in a month, in US dollars")}
          value={limit()}
          change={(v) => limit.set(v)}
          submit={() => void save()}
        />
        <Field
          id="ai-address"
          label={t("Address of the provider")}
          value={address()}
          change={(v) => address.set(v)}
          placeholder={openAi}
          autoComplete="url"
          submit={() => void save()}
        />
      </View>
      <Text style={type.meta}>
        {t(
          "The limit is for all accounts together. With 0, nothing is asked. You can use OpenAI, or another provider or program with the same interface (Responses).",
        )}
      </Text>
      {moved() && before.has_key
        ? (
          <Notice
            id="ai-moved"
            tone="fair"
            text={t("With a new address, Heya forgets the key. Enter the key again after saving.")}
          />
        )
        : null}
      {error() ? <Notice id="ai-error" tone="poor" text={error()} /> : null}
      <View style={row}>
        <Button
          small
          id="ai-save"
          label={busy() ? t("Saving…") : t("Save")}
          disabled={busy() || !dirty()}
          press={() => void save()}
        />
      </View>
    </View>
  );
}

/** How much of the month's limit is gone. */
function Spent(p: { settings: AiSettings }) {
  const share = () => {
    const { cents_per_month: most, cents_used: used } = p.settings;
    return most ? Math.min(1, used / most) : 0;
  };
  return (
    <Row
      id="ai-spent"
      name={t("Spent this month")}
      description={t("{used} of {most}. The next month begins on {date}.", {
        used: dollars(p.settings.cents_used),
        most: dollars(p.settings.cents_per_month),
        date: longDate(p.settings.month_ends_at.slice(0, 10)),
      })}
    >
      <View
        accessibilityElementsHidden
        style={{ width: 120, height: 5, borderRadius: 3, backgroundColor: ink.rule }}
      >
        <View
          style={{
            width: `${share() * 100}%`,
            height: 5,
            borderRadius: 3,
            backgroundColor: ink.accent,
          }}
        />
      </View>
    </Row>
  );
}

export function AiPanel(p: { account?: boolean }) {
  const state = live(() => aiSettings());
  // An older server does not ask the provider for its models, and cannot test one feature.
  const models = p.account ? undefined : live(() => aiModels());
  const asks = computed(() => !!models?.data());
  /** The feature that is tested now, and what the tests found. */
  const tested = signal("");
  const found = signal<Record<string, [string, Tone]>>({});
  const say = outcome();
  const keying = signal(false);
  const choosing = signal("");
  /** The character of the radio host whose voice is being chosen. */
  const speaking = signal("");
  const testing = signal(false);
  const task = computed(() => state.data()?.tasks.find((item) => item.name === choosing()));
  const picking = computed(() => !!task());
  const voiced = computed(() => !!state.data()?.host_voices?.length);
  const again = () => void state.refresh();
  // What was spent changes often. The fields start over only when the settings themselves changed.
  const settings = computed(() => {
    const now = state.data();
    return now ? JSON.stringify([same(now), now.has_key]) : "";
  });
  const status = (): [string, Tone] => {
    const now = state.data()!.state;
    return states()[now] ?? [now, "quiet"];
  };
  async function turn(on: boolean) {
    try {
      await setAi({ ...same(untracked(state.data)!), on });
      say.say(
        on
          ? t("AI is on. Choose in Users who may use it.")
          : t("AI is off. Nothing is sent to the provider."),
      );
    } catch (e) {
      say.say(failure(e).message, "poor");
    }
    again();
  }
  async function test() {
    if (untracked(testing)) return;
    testing.set(true);
    try {
      say.say(...foundBy(await testAi()));
    } catch (e) {
      say.say(failure(e).message, "poor");
    } finally {
      testing.set(false);
    }
    again();
  }
  async function testTask(name: string) {
    if (untracked(tested)) return;
    tested.set(name);
    let result: [string, Tone];
    try {
      result = foundBy(await testAi({ task: name }), true);
    } catch (e) {
      result = [failure(e).message, "poor"];
    }
    found.set({ ...untracked(found), [name]: result });
    tested.set("");
    again();
  }
  /** The model of a feature, and what an administrator should know about it. */
  const about = (item: AiTask) => {
    if (item.on === false) return t("Off");
    const now = models?.data()?.tasks.find((x) => x.name === item.name);
    const more = sentences(
      now?.gone ? t("The provider no longer lists this model. Heya keeps asking for it.") : "",
      now?.ends_on ? t("The provider ends it on {date}.", { date: longDate(now.ends_on) }) : "",
      found()[item.name]?.[0] ?? "",
    );
    return [item.model, more].filter(Boolean).join("  ·  ");
  };
  return (
    <Panel>
      <View style={{ maxWidth: 760, width: "100%", gap: 18 }}>
        {state.error()?.status === 404
          ? (
            <Notice
              id="ai-old-server"
              tone="fair"
              text={t("This server does not have AI settings yet. Update it to see them.")}
            />
          )
          : <Pending live={state} id="ai" what={t("AI settings")} />}
        {say.view("ai-outcome")}
        {state.data() && p.account
          ? (
            <Group title={t("AI provider")}>
              <Row
                id="ai-key"
                name={t("API key")}
                description={state.data()!.has_key
                  ? t("The server keeps the key encrypted and never shows it.")
                  : t("The provider gives you a key on its website.")}
              >
                <View style={[row, { gap: 10, flexWrap: "wrap", alignContent: "center" }]}>
                  <Badge id="ai-state" label={status()[0]} tone={status()[1]} />
                  <Button
                    small
                    id="ai-test"
                    label={testing() ? t("Asking…") : t("Test")}
                    about={t("API key")}
                    disabled={testing()}
                    press={() => void test()}
                  />
                  <Button
                    small
                    id="ai-key-change"
                    label={state.data()!.has_key ? t("Change key") : t("Add key")}
                    press={() => keying.set(true)}
                  />
                </View>
              </Row>
              <Spent settings={state.data()!} />
              <Row
                name={t("Features and limits")}
                description={t("Choose models and set the monthly spending limit.")}
              >
                <Button
                  small
                  label={t("Open AI")}
                  press={() => openSection("Settings", "AI provider")}
                />
              </Row>
            </Group>
          )
          : state.data()
          ? (
            <>
              <Group>
                <SwitchChoice
                  id="ai-on"
                  name={t("Use AI")}
                  description={t(
                    "Some features ask an AI provider. It charges you for each answer.",
                  )}
                  checked={state.data()!.on}
                  change={(on) => void turn(on)}
                />
                <Row name={t("API key")} description={status()[0]}>
                  <Button
                    small
                    id="ai-service"
                    label={t("Online services")}
                    press={() => openSection("Settings", "AI key")}
                  />
                </Row>
                <Spent settings={state.data()!} />
                <Row
                  name={t("Who may use it")}
                  description={t("Each user has one switch for AI and one for AI apps.")}
                >
                  <Button
                    small
                    id="ai-users"
                    label={t("Open Users")}
                    press={() => openSection("Settings", "Accounts")}
                  />
                </Row>
              </Group>
              <Each of={settings() ? [state.data()!] : []} key={() => settings()}>
                {(now) => <Provider settings={untracked(now)} done={again} />}
              </Each>
              <Group
                title={t("Features")}
                footer={t("A larger model answers better and costs more.")}
              >
                <Each of={state.data()!.tasks} key={(item) => item.name}>
                  {(item) => (
                    <Row
                      id={"ai-task-" + item().name}
                      name={nameOf(item())}
                      description={about(item())}
                    >
                      <View style={[row, { gap: 10 }]}>
                        {asks() && item().on !== false
                          ? (
                            <Button
                              small
                              id={"ai-test-" + item().name}
                              label={tested() === item().name ? t("Asking…") : t("Test")}
                              about={nameOf(item())}
                              disabled={!!tested()}
                              press={() => void testTask(untracked(item).name)}
                            />
                          )
                          : null}
                        <Button
                          small
                          id={"ai-choose-" + item().name}
                          label={t("Change")}
                          about={nameOf(item())}
                          press={() => choosing.set(untracked(item).name)}
                        />
                      </View>
                    </Row>
                  )}
                </Each>
              </Group>
              {voiced()
                ? (
                  <HostVoices
                    settings={state.data()!}
                    models={models!}
                    change={(character) => speaking.set(character)}
                  />
                )
                : null}
              <AllowAiApps />
              <Group title={t("What leaves your server")}>
                <Row
                  id="ai-leaves"
                  name={t("Only what a question needs")}
                  description={t(
                    "The question, and names of titles that help to answer it. Never the places of files, account names or addresses. What an account played is sent only when that account allows it.",
                  )}
                />
              </Group>
            </>
          )
          : null}
        {keying()
          ? (
            <SecretDialog
              id="ai-key"
              label={t("API key of the AI provider")}
              title={t("API key")}
              about={t(
                "The server stores the key encrypted and sends it to the address of the provider only. The provider charges for what Heya asks, up to your limit.",
              )}
              fields={[{ key: "key", id: "ai-key-text", label: t("API key") }]}
              missing={t("Enter the API key.")}
              save={({ key }) => setAiKey(key)}
              saved={t("Saved the key.")}
              remove={untracked(state.data)?.has_key ? removeAiKey : undefined}
              removed={t("Removed the key.")}
              get={untracked(state.data)?.address.startsWith(openAi)
                ? { label: t("Get a key"), url: "https://platform.openai.com/api-keys" }
                : undefined}
              close={() => keying.set(false)}
              done={again}
            />
          )
          : null}
        {speaking()
          ? (
            <ChooseVoice
              settings={state.data()!}
              models={models!}
              character={untracked(speaking)}
              close={() => speaking.set("")}
              done={again}
            />
          )
          : null}
        {picking()
          ? (
            <ChooseModel
              settings={untracked(state.data)!}
              task={untracked(task)!}
              title={nameOf(untracked(task)!)}
              models={models!}
              close={() => choosing.set("")}
              done={() => {
                again();
                if (untracked(asks)) void models?.refresh();
              }}
            />
          )
          : null}
      </View>
    </Panel>
  );
}
