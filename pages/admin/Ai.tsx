// Administration › AI: the provider and its key, what a month may cost, a model for each task, AI
// apps, and the way to who may use it. What a person chooses is in Settings › AI.
import { computed, signal, Text, untracked, View } from "nsh";
import { later, number, said, t } from "../../i18n";
import {
  type AiChoice,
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
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { longDate } from "../../library";
import { openSection } from "../../store";
import { ink, row, type } from "../../theme";
import { Group, Row, SwitchChoice } from "../settings/controls";
import { AllowAiApps } from "./CompatibleApps";
import { type Tone } from "./format";
import { SecretDialog } from "./SecretDialog";
import { Badge, Choices, Field, Notice, outcome, Panel, Pending, Switch } from "./parts";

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
/** What the test found, in words that say what to do. */
const results: Record<string, [string, Tone]> = {
  ready: [later("The provider answered. AI is ready."), "good"],
  no_key: [later("Add a key first."), "fair"],
  key_refused: [later("The provider refused the key. Check it, or make a new one."), "poor"],
  no_credit: [later("The account at the provider has no credit left. Add some there."), "poor"],
  limit_reached: [later("The limit for this month is reached. Raise it, or wait."), "fair"],
  model_unknown: [later("The provider does not know the chosen model. Choose another."), "poor"],
  waiting: [later("The provider asks to wait. Try again in a few minutes."), "fair"],
  unreachable: [later("The provider does not answer. Check the address."), "poor"],
};
const tasks: Record<string, string> = {
  assistant: later("Assistant"),
  titles: later("Find a movie or show from a description"),
  tonight: later("Tonight"),
  recap: later("Previously on…"),
  covers: later("Covers for playlists"),
  host: later("Radio host"),
  tidy: later("Suggest matches for titles that wait"),
};
const nameOf = (task: AiTask) => tasks[task.name] ? said(tasks[task.name]!) : task.title;

const dollars = (cents: number) => "$" + number(cents / 100, 2);
/** "5", "5.50" or "5,50" as an amount. Undefined for anything else. */
const amount = (text: string) =>
  /^\d{1,7}([.,]\d{1,4})?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) : undefined;
const typed = (cents: number) => String(Math.round(cents * 100) / 10_000);

const same = (now: AiSettings) => ({
  on: now.on,
  address: now.address,
  cents_per_month: now.cents_per_month,
});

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

const another = "another model";

/** The model of one task. One that Heya does not know needs its prices, or no limit holds. */
function ChooseModel(
  p: { settings: AiSettings; task: AiTask; close: () => void; done: () => void },
) {
  const { settings, task } = p;
  const known = settings.models.some((m) => m.model === task.model);
  const model = signal(known ? task.model : another);
  const on = signal(task.on !== false);
  const name = signal(known ? "" : task.model);
  // Prices are shown in dollars, as providers list them.
  const input = signal(known ? "" : typed(task.input_cents));
  const cached = signal(known ? "" : typed(task.cached_cents));
  const output = signal(known ? "" : typed(task.output_cents));
  const busy = signal(false);
  const error = signal("");
  const priceOf = computed(() => settings.models.find((m) => m.model === model()));
  async function save() {
    if (untracked(busy)) return;
    let choice: AiChoice = { name: task.name, model: untracked(model), on: untracked(on) };
    if (choice.model === another) {
      const [input_cents, cached_cents, output_cents] = [input, cached, output].map((field) => {
        const value = amount(untracked(field));
        return value === undefined ? undefined : Math.round(value * 10_000) / 100;
      });
      if (!untracked(name).trim()) return error.set(t("Enter the name of the model."));
      if (input_cents === undefined || cached_cents === undefined || output_cents === undefined) {
        return error.set(t("Enter all three prices. Without them, the limit cannot hold."));
      }
      choice = {
        name: task.name,
        on: untracked(on),
        model: untracked(name).trim(),
        prices: { input_cents, cached_cents, output_cents },
      };
    }
    busy.set(true);
    error.set("");
    try {
      await setAi({ ...same(settings), tasks: [choice] });
      notify(t("Saved the AI settings."), { tone: "good" });
      p.done();
      p.close();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Choose a model")}
      title={nameOf(task)}
      closeId="close-ai-model"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Switch
          id="ai-task-on"
          name={t("Turned on")}
          description={t("Off: nobody sees this feature, and it costs nothing.")}
          on={on()}
          change={(value) => on.set(value)}
        />
        <Choices
          id="ai-model"
          label={t("Model")}
          items={[
            // A picture model cannot write, and the other way round.
            ...settings.models.filter((m) => m.makes === task.needs)
              .map((m) => ({ id: m.model, label: m.model })),
            { id: another, label: t("Another model") },
          ]}
          value={model()}
          choose={(id) => model.set(id)}
        />
        {priceOf()
          ? (
            <Text testID="ai-price" style={type.meta}>
              {task.needs === "pictures"
                ? t("A picture costs one to five cents.")
                : task.needs === "speech"
                ? t("Each time the host speaks costs about two cents.")
                : t(
                  "A million tokens, about 750,000 words, cost {input} to read and {output} to write.",
                  {
                    input: dollars(priceOf()!.input_cents),
                    output: dollars(priceOf()!.output_cents),
                  },
                )}
            </Text>
          )
          : (
            <View style={{ gap: 12 }}>
              <Field
                id="ai-model-name"
                label={t("Name of the model")}
                value={name()}
                change={(v) => name.set(v)}
              />
              <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
                <Field
                  id="ai-price-input"
                  label={t("Input")}
                  value={input()}
                  change={(v) => input.set(v)}
                />
                <Field
                  id="ai-price-cached"
                  label={t("Cached input")}
                  value={cached()}
                  change={(v) => cached.set(v)}
                />
                <Field
                  id="ai-price-output"
                  label={t("Output")}
                  value={output()}
                  change={(v) => output.set(v)}
                />
              </View>
              <Text style={type.meta}>
                {t(
                  "US dollars for a million tokens, as the provider lists them. Heya needs them to keep to your limit.",
                )}
              </Text>
            </View>
          )}
        {error() ? <Notice id="ai-model-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="ai-model-save"
            primary
            label={busy() ? t("Saving…") : t("Save")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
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

export function AiPanel() {
  const state = live(() => aiSettings());
  const say = outcome();
  const keying = signal(false);
  const choosing = signal("");
  const testing = signal(false);
  const task = computed(() => state.data()?.tasks.find((item) => item.name === choosing()));
  const picking = computed(() => !!task());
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
      const { result } = await testAi();
      const [text, tone] = results[result] ??
        [later("The test did not work. The log of the server says more."), "poor" as Tone];
      say.say(said(text), tone);
    } catch (e) {
      say.say(failure(e).message, "poor");
    } finally {
      testing.set(false);
    }
    again();
  }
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
        {state.data()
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
                      description={item().on === false ? t("Off") : item().model}
                    >
                      <Button
                        small
                        id={"ai-choose-" + item().name}
                        label={t("Change")}
                        about={nameOf(item())}
                        press={() => choosing.set(untracked(item).name)}
                      />
                    </Row>
                  )}
                </Each>
              </Group>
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
        {picking()
          ? (
            <ChooseModel
              settings={untracked(state.data)!}
              task={untracked(task)!}
              close={() => choosing.set("")}
              done={again}
            />
          )
          : null}
      </View>
    </Panel>
  );
}
