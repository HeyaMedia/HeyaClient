// Administration › Metadata: the services that translate lyrics, their keys and limits.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import * as admin from "../../api/admin";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { type Tone } from "./format";
import { Badge, Choices, Field, Notice, Pending } from "./parts";

type Settings = admin.Translation;
type Translator = Settings["translators"][number];

const states: Record<string, [string, Tone]> = {
  no_key: ["No key", "quiet"],
  ready: ["Ready", "good"],
  key_refused: ["Key refused", "poor"],
  limit_reached: ["Limit reached", "fair"],
  waiting: ["Waiting", "fair"],
};
const pages: Record<string, string> = {
  deepl: "https://www.deepl.com/pro-api",
  google: "https://cloud.google.com/translate/docs/setup",
};
const characters = (n: number) => n.toLocaleString() + (n === 1 ? " character" : " characters");

function Key(p: { of: Translator; close: () => void; done: () => void }) {
  const key = signal("");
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
    const next = untracked(key).trim();
    if (!next) return error.set("Enter the API key.");
    void run(
      () => admin.setTranslationKey(p.of.name, next),
      "Saved the key of " + p.of.label + ".",
    );
  }
  return (
    <Modal
      form
      label={"API key of " + p.of.label}
      title={p.of.label}
      closeId="close-translation-key"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          The server stores the key encrypted and sends it to this service only. The service gets
          the lines of a song and nothing about who listens. It can charge for what it translates.
        </Text>
        <Field
          id="translation-key"
          label="API key"
          masked
          autoComplete="off"
          value={key()}
          change={(v) => key.set(v)}
          submit={save}
        />
        {error() ? <Notice id="translation-key-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {p.of.state === "no_key" ? null : (
            <Button
              quiet
              id="translation-key-remove"
              label="Remove"
              disabled={busy()}
              press={() =>
                void run(
                  () => admin.removeTranslationKey(p.of.name),
                  "Removed the key of " + p.of.label + ".",
                )}
            />
          )}
          {pages[p.of.name]
            ? <Button quiet label="Get a key" press={() => void openUrl(pages[p.of.name])} />
            : null}
          <Button
            id="translation-key-save"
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

/** Which service is asked first, and how much each may get. */
function Use(p: { settings: Settings; done: () => void }) {
  const before = p.settings;
  const first = signal(before.order[0] ?? "off");
  const month = signal(String(before.characters_per_month));
  const day = signal(String(before.characters_per_account_and_day));
  const busy = signal(false);
  const error = signal("");
  const number = (text: string) => /^\d{1,12}$/.test(text.trim()) ? Number(text) : undefined;
  const dirty = computed(() =>
    first() !== (before.order[0] ?? "off") || number(month()) !== before.characters_per_month ||
    number(day()) !== before.characters_per_account_and_day
  );
  async function save() {
    const [characters_per_month, characters_per_account_and_day] = [
      number(untracked(month)),
      number(untracked(day)),
    ];
    if (characters_per_month === undefined || characters_per_account_and_day === undefined) {
      return error.set("Enter each limit as a whole number.");
    }
    const chosen = untracked(first);
    const all = before.translators.map((t) => t.name);
    busy.set(true);
    error.set("");
    try {
      await admin.setTranslation({
        characters_per_month,
        characters_per_account_and_day,
        // The other one helps out when the first cannot.
        order: chosen === "off"
          ? []
          : chosen === before.order[0]
          ? before.order
          : [chosen, ...all.filter((name) => name !== chosen)],
      });
      notify("Saved how lyrics are translated.", { tone: "good" });
      p.done();
    } catch (e) {
      error.set(failure(e).message);
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 14 }}>
      <Choices
        id="translation-first"
        label="Ask first"
        items={[
          ...before.translators.map((t) => ({ id: t.name, label: t.label })),
          { id: "off", label: "Off" },
        ]}
        value={first()}
        choose={(id) => first.set(id)}
      />
      <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
        <Field
          id="translation-month"
          label="Characters a month for each service"
          value={month()}
          change={(v) => month.set(v)}
        />
        <Field
          id="translation-day"
          label="Characters a day for each account"
          value={day()}
          change={(v) => day.set(v)}
        />
      </View>
      <Text style={type.meta}>
        A song has about 1,500 characters. It is translated once for each language, then kept.
      </Text>
      {error() ? <Notice id="translation-error" tone="poor" text={error()} /> : null}
      <View style={row}>
        <Button
          small
          id="translation-save"
          label={busy() ? "Saving…" : "Save"}
          disabled={busy() || !dirty()}
          press={() => void save()}
        />
      </View>
    </View>
  );
}

export function Translation() {
  const state = live(() => admin.translation());
  const editing = signal("");
  const edited = computed(() => state.data()?.translators.find((t) => t.name === editing()));
  const open = computed(() => !!edited());
  // The fields start over only when the settings themselves changed.
  const settings = computed(() => state.data() ? JSON.stringify([state.data()]) : "");
  const again = () => void state.refresh();
  return (
    <View style={{ gap: 16 }}>
      <Pending live={state} id="translation" what="translation services" />
      <Each of={settings() ? [state.data()!] : []} key={() => settings()}>
        {(now) => (
          <View style={{ gap: 18 }}>
            <Group>
              <Each of={now().translators} key={(t) => t.name}>
                {(t) => {
                  const said = () => states[t().state] ?? [t().state, "quiet"] as [string, Tone];
                  return (
                    <Row
                      id={"translator-" + t().name}
                      name={t().label}
                      description={characters(t().characters_this_month) + " this month"}
                    >
                      <View style={[row, { gap: 12 }]}>
                        <Badge label={said()[0]} tone={said()[1]} />
                        <Button
                          small
                          id={"translator-key-" + t().name}
                          label={t().state === "no_key" ? "Add key" : "Change key"}
                          about={t().label}
                          press={() => editing.set(t().name)}
                        />
                      </View>
                    </Row>
                  );
                }}
              </Each>
            </Group>
            <Use settings={now()} done={again} />
          </View>
        )}
      </Each>
      {open() ? <Key of={edited()!} close={() => editing.set("")} done={again} /> : null}
    </View>
  );
}
