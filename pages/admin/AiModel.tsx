// The model of one feature of AI: a choice from what the provider lists, with prices, and a try
// before it is saved. A model whose price nobody knows needs one, or no limit holds.
import { computed, signal, Text, untracked, View, type ViewRef } from "nsh";
import { RadioGroup } from "nsh/base";
import { later, number, plural, said, sentences, t } from "../../i18n";
import {
  type AiChoice,
  type AiListedModel,
  type AiModels,
  aiModels,
  type AiSettings,
  type AiTask,
  type AiTried,
  setAi,
  testAi,
} from "../../api/ai";
import { failure } from "../../api/client";
import type { Live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { Sheet } from "../../components/Sheet";
import { notify } from "../../components/Toast";
import { longDate } from "../../library";
import { ink, rounding, row, type } from "../../theme";
import { Segment } from "../settings/controls";
import { type Tone, when } from "./format";
import { Badge, Field, Notice, Switch } from "./parts";

export const dollars = (cents: number) => "$" + number(cents / 100, 2);
/** One question costs a part of a cent, which two digits would show as nothing. */
const smallDollars = (cents: number) =>
  "$" + number(cents / 100, cents >= 1 || cents === 0 ? 2 : cents >= 0.1 ? 3 : 4);
/** "5", "5.50" or "5,50" as an amount. Undefined for anything else. */
export const amount = (text: string) =>
  /^\d{1,7}([.,]\d{1,4})?$/.test(text.trim()) ? Number(text.trim().replace(",", ".")) : undefined;
export const typed = (cents: number) => String(Math.round(cents * 100) / 10_000);

export const same = (now: AiSettings) => ({
  on: now.on,
  address: now.address,
  cents_per_month: now.cents_per_month,
});

/** What a test found, in words that say what to do. */
const results: Record<string, [string, Tone]> = {
  ready: [later("The provider answered. AI is ready."), "good"],
  no_key: [later("Add a key first."), "fair"],
  key_refused: [later("The provider refused the key. Check it, or make a new one."), "poor"],
  no_credit: [later("The account at the provider has no credit left. Add some there."), "poor"],
  limit_reached: [later("The limit for this month is reached. Raise it, or wait."), "fair"],
  model_unknown: [later("The provider does not know the chosen model. Choose another."), "poor"],
  no_tools: [
    later("The model answers, but it cannot use what Heya offers it. Choose another."),
    "poor",
  ],
  waiting: [later("The provider asks to wait. Try again in a few minutes."), "fair"],
  unreachable: [later("The provider does not answer. Check the address."), "poor"],
};
/** The words for a test, and of one feature also what it cost. */
export function foundBy(tried: AiTried, one = false): [string, Tone] {
  const [text, tone] = one && tried.result === "ready"
    ? [later("The model works."), "good" as Tone]
    : results[tried.result] ??
      [later("The test did not work. The log of the server says more."), "poor" as Tone];
  return [
    sentences(
      said(text),
      tried.cents == null ? "" : t("It cost {cost}.", { cost: smallDollars(tried.cents) }),
    ),
    tone,
  ];
}

const marks: Record<string, [string, Tone]> = {
  recommended: [later("Recommended"), "good"],
  cheapest: [later("Cheapest"), "quiet"],
  best: [later("Best"), "quiet"],
};
const another = "another";
/** With more than this, a field to search them helps. */
const many = 10;

export function ChooseModel(
  p: {
    settings: AiSettings;
    task: AiTask;
    title: string;
    models: Live<AiModels>;
    close: () => void;
    done: () => void;
  },
) {
  const { settings, task } = p;
  // An older server knows no price of a minute.
  const spoken = task.needs === "speech" && task.minute_cents != null;
  /** The server asks the provider for its models. An older one only knows some by itself. */
  const asks = computed(() => !!p.models.data());
  const listed = computed<AiListedModel[]>(() =>
    p.models.data()?.tasks.find((x) => x.name === task.name)?.models ??
      settings.models.filter((m) => m.makes === task.needs)
        .map((m) => ({ model: m.model, group: "fits", prices: m }))
  );
  const model = signal(task.model);
  const entry = computed(() => listed().find((m) => m.model === model()));
  const typing = computed(() => !entry());
  const unpriced = computed(() => !entry()?.prices);
  const on = signal(task.on !== false);
  const name = signal(task.model);
  // Prices are shown in dollars, as providers list them.
  const input = signal(typed(task.input_cents));
  const cached = signal(typed(task.cached_cents));
  const output = signal(typed(task.output_cents));
  /** Some voices are paid by the minute. Left empty, a minute costs nothing by itself. */
  const minute = signal(task.minute_cents ? typed(task.minute_cents) : "");
  const busy = signal(false);
  const trying = signal(false);
  const looking = signal(false);
  const error = signal("");
  const tried = signal<[string, Tone] | null>(null);
  const more = signal(false);
  const sought = signal("");
  const others = computed(() => listed().filter((m) => m.group !== "fits"));
  const open = computed(() => more() || others().some((m) => m.model === task.model));
  const shown = computed(() => {
    const words = sought().trim().toLowerCase();
    return others().filter((m) => m.model === model() || m.model.toLowerCase().includes(words));
  });
  const problem = computed(() => p.models.data()?.problem ?? "");
  let group: ViewRef | undefined;

  function choose(id: string) {
    if (id === untracked(model)) return;
    model.set(id);
    tried.set(null);
    error.set("");
    // The prices of one model say nothing about another.
    const back = id === task.model;
    input.set(back ? typed(task.input_cents) : "");
    cached.set(back ? typed(task.cached_cents) : "");
    output.set(back ? typed(task.output_cents) : "");
    minute.set(back && task.minute_cents ? typed(task.minute_cents) : "");
    if (id === another) name.set("");
  }
  /** What is chosen, or nothing and a word on what is missing. */
  function chosen(): Pick<AiChoice, "model" | "prices"> | undefined {
    error.set("");
    const wanted = untracked(typing) ? untracked(name).trim() : untracked(model);
    if (!wanted) return void error.set(t("Enter the name of the model."));
    if (!untracked(unpriced)) return { model: wanted };
    const [input_cents, cached_cents, output_cents] = [input, cached, output].map((field) => {
      const value = amount(untracked(field));
      return value === undefined ? undefined : Math.round(value * 10_000) / 100;
    });
    if (input_cents === undefined || cached_cents === undefined || output_cents === undefined) {
      return void error.set(t("Enter all three prices. Without them, the limit cannot hold."));
    }
    if (!spoken) return { model: wanted, prices: { input_cents, cached_cents, output_cents } };
    const each = untracked(minute).trim() ? amount(untracked(minute)) : 0;
    if (each === undefined) {
      return void error.set(t("Enter the price of a minute as an amount, or leave it empty."));
    }
    const minute_cents = Math.round(each * 10_000) / 100;
    return { model: wanted, prices: { input_cents, cached_cents, output_cents, minute_cents } };
  }
  async function save() {
    const choice = untracked(busy) ? undefined : chosen();
    if (!choice) return;
    busy.set(true);
    try {
      await setAi({
        ...same(settings),
        tasks: [{ name: task.name, on: untracked(on), ...choice }],
      });
      notify(t("Saved the AI settings."), { tone: "good" });
      p.done();
      p.close();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  async function attempt() {
    const choice = untracked(trying) ? undefined : chosen();
    if (!choice) return;
    const about = untracked(model);
    trying.set(true);
    tried.set(null);
    try {
      const found = foundBy(await testAi({ task: task.name, ...choice }), true);
      if (untracked(model) === about) tried.set(found);
    } catch (e) {
      tried.set([failure(e).message, "poor"]);
    } finally {
      trying.set(false);
    }
    p.done();
  }
  async function look() {
    if (untracked(looking)) return;
    looking.set(true);
    try {
      p.models.set(await aiModels(true));
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      looking.set(false);
    }
  }
  const line = (m: AiListedModel) =>
    sentences(
      !m.prices
        ? t("Price unknown.")
        : m.prices.minute_cents
        ? t("{cost} for a minute of speech.", { cost: dollars(m.prices.minute_cents) })
        : task.needs === "text"
        ? t("{input} to read, {output} to write.", {
          input: dollars(m.prices.input_cents),
          output: dollars(m.prices.output_cents),
        })
        : t("{input} to read, {output} to make.", {
          input: dollars(m.prices.input_cents),
          output: dollars(m.prices.output_cents),
        }),
      m.ends_on ? t("The provider ends it on {date}.", { date: longDate(m.ends_on) }) : "",
    );
  const option = (id: string, label: string, about: () => string, mark?: [string, Tone]) => (
    <Segment
      id={"ai-model-" + id}
      label={[label, mark ? said(mark[0]) : "", about()].filter(Boolean).join(", ")}
      on={model() === id || id === another && typing()}
      group={() => group}
      choose={() => choose(id)}
      style={[row, {
        gap: 12,
        paddingHorizontal: 13,
        paddingVertical: 9,
        minHeight: 48,
        width: "100%",
        ...rounding.button,
        backgroundColor: model() === id || id === another && typing() ? ink.selected : ink.surface,
      }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[type.label, { numberOfLines: 1 }]}>{label}</Text>
        {about() ? <Text style={[type.meta, { fontSize: 12.5 }]}>{about()}</Text> : null}
      </View>
      {mark
        ? (
          <View>
            <Badge label={said(mark[0])} tone={mark[1]} />
          </View>
        )
        : null}
      <View style={{ width: 16 }}>
        {model() === id || id === another && typing()
          ? <Icon name="check" size={16} color={ink.accent} />
          : null}
      </View>
    </Segment>
  );
  /** What Heya has to be told about the chosen model, right below it. */
  const fields = () => (
    <View style={{ gap: 12, paddingHorizontal: 13, paddingTop: 6, paddingBottom: 10 }}>
      {typing()
        ? (
          <Field
            id="ai-model-name"
            label={t("Name of the model")}
            value={name()}
            change={(v) => name.set(v)}
          />
        )
        : null}
      {unpriced()
        ? (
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
              change={(v) =>
                cached.set(v)}
            />
            <Field
              id="ai-price-output"
              label={t("Output")}
              value={output()}
              change={(v) => output.set(v)}
            />
            {spoken
              ? (
                <Field
                  id="ai-price-minute"
                  label={t("A minute of speech")}
                  hint={t("Leave it empty if the provider has no such price.")}
                  value={minute()}
                  change={(v) => minute.set(v)}
                />
              )
              : null}
          </View>
        )
        : null}
      <Text style={type.meta}>
        {t(
          "US dollars for a million tokens, as the provider lists them. Heya needs them to keep to your limit.",
        )}
      </Text>
    </View>
  );
  const listedOption = (m: () => AiListedModel) => (
    <View>
      {option(m().model, m().model, () => line(m()), marks[m().mark ?? ""])}
      {unpriced() && model() === m().model ? fields() : null}
    </View>
  );
  const actions = () => (
    <View style={{ gap: 12, flex: 1 }}>
      {error() ? <Notice id="ai-model-error" tone="poor" text={error()} /> : null}
      {tried() ? <Notice id="ai-tried" tone={tried()![1]} text={tried()![0]} /> : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        {asks()
          ? (
            <>
              <Button
                id="ai-model-try"
                label={trying() ? t("Asking…") : t("Test")}
                about={t("Model")}
                disabled={trying()}
                press={() => void attempt()}
              />
              <Text style={[type.meta, { flex: 1, minWidth: 120 }]}>
                {entry()?.test_cents == null
                  ? t("Nobody knows yet what a test costs.")
                  : t("A test costs about {cost}.", { cost: smallDollars(entry()!.test_cents!) })}
              </Text>
            </>
          )
          : <View style={{ flex: 1 }} />}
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
  );
  const heading = (text: string) => (
    <Text role="header" style={[type.label, { color: ink.secondary, paddingTop: 6 }]}>{text}</Text>
  );
  return (
    <Modal
      form
      label={t("Choose a model")}
      title={p.title}
      tall
      width={600}
      closeId="close-ai-model"
      close={p.close}
    >
      <Sheet actions={actions()}>
        <Switch
          id="ai-task-on"
          name={t("Turned on")}
          description={["host", "host_words"].includes(task.name)
            ? t("The host needs a voice and words. With one of them off, it does not speak.")
            : t("Off: nobody sees this feature, and it costs nothing.")}
          on={on()}
          change={(value) => on.set(value)}
        />
        {asks()
          ? (
            <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
              <Text testID="ai-models-asked" style={[type.meta, { flex: 1, minWidth: 180 }]}>
                {!p.models.data()!.asked_at
                  ? t("These are the models that Heya knows.")
                  : p.models.data()!.listed
                  ? t("The provider named these models on {when}.", {
                    when: when(p.models.data()!.asked_at),
                  })
                  : t("The provider names no models. You can enter one.")}
              </Text>
              <Button
                small
                id="ai-models-again"
                label={looking() ? t("Asking…") : t("Look again")}
                disabled={looking()}
                press={() => void look()}
              />
            </View>
          )
          : null}
        {problem()
          ? (
            <Notice
              id="ai-models-problem"
              tone="fair"
              text={problem() in results
                ? said(results[problem()]![0])
                : t("The provider did not send its models. Try again later.")}
            />
          )
          : null}
        <RadioGroup
          ref={(node) => {
            group = node;
          }}
          axis="vertical"
          accessibilityLabel={t("Model")}
          style={{ gap: 6 }}
        >
          <Each of={listed().filter((m) => m.group === "fits")} key={(m) => m.model}>
            {listedOption}
          </Each>
          {others().length ? heading(t("Other models")) : null}
          {others().length && !open()
            ? (
              <View style={row}>
                <Button
                  small
                  id="ai-models-more"
                  label={plural(others().length, "Show {n} model", "Show {n} models")}
                  press={() => more.set(true)}
                />
              </View>
            )
            : null}
          {open() && others().length > many
            ? (
              <Field
                id="ai-models-search"
                label={t("Search models")}
                value={sought()}
                change={(v) => sought.set(v)}
              />
            )
            : null}
          <Each of={open() ? shown() : []} key={(m) => m.model}>{listedOption}</Each>
          {option(another, t("Another model"), () => t("Enter its name and its prices."))}
          {typing() ? fields() : null}
        </RadioGroup>
        <Text testID="ai-price" style={type.meta}>
          {t("Prices are for a million tokens, which is about 750,000 words.")}
        </Text>
      </Sheet>
    </Modal>
  );
}
