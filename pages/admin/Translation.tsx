// Administration › Metadata: the services that translate lyrics, their keys and limits.
import { computed, signal, Text, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import * as admin from "../../api/admin";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { type Tone } from "./format";
import { SecretDialog } from "./SecretDialog";
import { Badge, Choices, Field, Notice, Pending } from "./parts";

type Settings = admin.Translation;
type Translator = Settings["translators"][number];

const states = (): Record<string, [string, Tone]> => ({
  no_key: [t("No key"), "quiet"],
  ready: [t("Ready"), "good"],
  key_refused: [t("Key refused"), "poor"],
  limit_reached: [t("Limit reached"), "fair"],
  waiting: [t("Waiting"), "fair"],
});
const pages: Record<string, string> = {
  deepl: "https://www.deepl.com/pro-api",
  google: "https://cloud.google.com/translate/docs/setup",
};

function Key(p: { of: Translator; close: () => void; done: () => void }) {
  const page = pages[p.of.name];
  return (
    <SecretDialog
      id="translation-key"
      label={t("API key of {label}", { label: p.of.label })}
      title={p.of.label}
      about={t(
        "The server stores the key encrypted and sends it to this service only. The service gets the lines of a song and nothing about who listens. It can charge for what it translates.",
      )}
      fields={[{ key: "key", id: "translation-key", label: t("API key") }]}
      missing={t("Enter the API key.")}
      save={({ key }) => admin.setTranslationKey(p.of.name, key)}
      saved={t("Saved the key of {label}.", { label: p.of.label })}
      remove={p.of.state === "no_key" ? undefined : () => admin.removeTranslationKey(p.of.name)}
      removed={t("Removed the key of {label}.", { label: p.of.label })}
      get={page ? { label: t("Get a key"), url: page } : undefined}
      close={p.close}
      done={p.done}
    />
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
      return error.set(t("Enter each limit as a whole number."));
    }
    const chosen = untracked(first);
    const all = before.translators.map((item) => item.name);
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
      notify(t("Saved how lyrics are translated."), { tone: "good" });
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
        label={t("Ask first")}
        items={[
          ...before.translators.map((item) => ({ id: item.name, label: item.label })),
          { id: "off", label: t("Off") },
        ]}
        value={first()}
        choose={(id) => first.set(id)}
      />
      <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
        <Field
          id="translation-month"
          label={t("Characters a month for each service")}
          value={month()}
          change={(v) => month.set(v)}
        />
        <Field
          id="translation-day"
          label={t("Characters a day for each account")}
          value={day()}
          change={(v) => day.set(v)}
        />
      </View>
      <Text style={type.meta}>
        {t(
          "A song has about 1,500 characters. It is translated once for each language, then kept.",
        )}
      </Text>
      {error() ? <Notice id="translation-error" tone="poor" text={error()} /> : null}
      <View style={row}>
        <Button
          small
          id="translation-save"
          label={busy() ? t("Saving…") : t("Save")}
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
  const edited = computed(() => state.data()?.translators.find((item) => item.name === editing()));
  const open = computed(() => !!edited());
  // The fields start over only when the settings themselves changed.
  const settings = computed(() => state.data() ? JSON.stringify([state.data()]) : "");
  const again = () => void state.refresh();
  return (
    <View style={{ gap: 16 }}>
      <Pending live={state} id="translation" what={t("translation services")} />
      <Each of={settings() ? [state.data()!] : []} key={() => settings()}>
        {(now) => (
          <View style={{ gap: 18 }}>
            <Group>
              <Each of={now().translators} key={(item) => item.name}>
                {(item) => {
                  const said = () =>
                    states()[item().state] ?? [item().state, "quiet"] as [string, Tone];
                  return (
                    <Row
                      id={"translator-" + item().name}
                      name={item().label}
                      description={plural(
                        item().characters_this_month,
                        "{n} character this month",
                        "{n} characters this month",
                      )}
                    >
                      <View style={[row, { gap: 12 }]}>
                        <Badge label={said()[0]} tone={said()[1]} />
                        <Button
                          small
                          id={"translator-key-" + item().name}
                          label={item().state === "no_key" ? t("Add key") : t("Change key")}
                          about={item().label}
                          press={() => editing.set(item().name)}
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
