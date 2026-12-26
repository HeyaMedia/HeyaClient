// The dialog for what a service gives this server to sign in with: saved once, never shown again.
import { openUrl, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { failure } from "../../api/client";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { row, type } from "../../theme";
import { Field, Notice } from "./parts";

interface Secret<K extends string> {
  key: K;
  id: string;
  label: string;
  /** Shown while typing, such as a user name. */
  plain?: boolean;
  /** Spaces around it count, as in a password. */
  exact?: boolean;
}

export function SecretDialog<K extends string>(p: {
  /** The start of the test IDs. */
  id: string;
  label: string;
  title: string;
  about: string;
  fields: readonly Secret<K>[];
  /** What to say when a field is empty. */
  missing: string;
  save: (values: Record<K, string>) => Promise<unknown>;
  saved: string;
  /** Left out while there is nothing to remove. */
  remove?: () => Promise<unknown>;
  removed: string;
  /** Where the service hands them out. */
  get?: { label: string; url: string };
  close: () => void;
  done: () => void;
}) {
  const values = signal<Partial<Record<K, string>>>({});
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
    const typed = untracked(values);
    const all = Object.fromEntries(
      p.fields.map((f) => [f.key, f.exact ? typed[f.key] ?? "" : (typed[f.key] ?? "").trim()]),
    ) as Record<K, string>;
    if (p.fields.some((f) => !all[f.key])) return error.set(p.missing);
    void run(() => p.save(all), p.saved);
  }
  return (
    <Modal form label={p.label} title={p.title} closeId={"close-" + p.id} close={p.close}>
      <View style={{ gap: 16 }}>
        <Text style={type.body}>{p.about}</Text>
        <Each of={p.fields} key={(f) => f.key}>
          {(f) => (
            <Field
              id={f().id}
              label={f().label}
              masked={!f().plain}
              autoComplete="off"
              value={values()[f().key] ?? ""}
              change={(v) => values.update((all) => ({ ...all, [f().key]: v }))}
              submit={save}
            />
          )}
        </Each>
        {error() ? <Notice id={p.id + "-error"} tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {p.remove
            ? (
              <Button
                quiet
                id={p.id + "-remove"}
                label={t("Remove")}
                disabled={busy()}
                press={() => void run(p.remove!, p.removed)}
              />
            )
            : null}
          {p.get
            ? <Button quiet label={p.get.label} press={() => void openUrl(p.get!.url)} />
            : null}
          <Button
            id={p.id + "-save"}
            primary
            label={busy() ? t("Saving…") : t("Save")}
            disabled={busy()}
            press={save}
          />
        </View>
      </View>
    </Modal>
  );
}
