import { cleanup, computed, effect, openUrl, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { t } from "../i18n";
import { Audio, AudioEvents } from "../player/audio";
import { autoEqLicense, type AutoEqResult, loadAutoEq, searchAutoEq } from "../api/autoEq";
import { audioOutput, profileOutputId, setOutputProfile } from "../player/sound";
import { ink, rounding, row, sunken, type } from "../theme";
import { Button, Tap } from "./Controls";
import { Modal, modalScope } from "./Modal";

/** Follows the system's output, and holds the dialog for headphones: the app has one of each. */
export function OutputDevice() {
  return (
    <>
      <AudioEvents onOutput={(event) => audioOutput.set(event.device ?? null)} />
      <HeadphonePicker />
    </>
  );
}

// The search for headphones is a dialog. It stands outside the equalizer, which
// can close under it.
const picker = signal<string | null>(null);
let finished: (() => void) | undefined;
/** Asks for the headphones on the present output. `after` runs once the dialog closed. */
export function chooseHeadphones(after?: () => void) {
  finished = after;
  picker.set(untracked(profileOutputId));
}
export function HeadphonePicker() {
  effect(() => {
    const id = profileOutputId();
    const opened = untracked(picker);
    if (opened && opened !== id) {
      queueMicrotask(() => {
        if (picker() === opened) picker.set(null);
      });
    }
  });
  const pickerOpen = computed(() => !!picker() && picker() === profileOutputId());
  cleanup(() => picker.set(null));
  return (
    <View style={{ position: "absolute" }}>
      {pickerOpen()
        ? (
          <CorrectionPicker
            id={picker()!}
            close={() => {
              picker.set(null);
              finished?.();
              finished = undefined;
            }}
          />
        )
        : null}
    </View>
  );
}

function CorrectionPicker(p: { id: string; close: () => void }) {
  return (
    <Modal
      title={t("Choose your headphones")}
      label={t("Choose your headphones")}
      closeId="close-autoeq"
      close={p.close}
      width={600}
      tall
    >
      <AutoEqSearch id={p.id} close={p.close} />
    </Modal>
  );
}

function AutoEqSearch(p: { id: string; close: () => void }) {
  const query = signal("");
  const matches = signal<AutoEqResult[]>([]);
  const loading = signal(false);
  const downloading = signal(false);
  const status = signal("");
  const scope = modalScope();
  let request = 0;
  let disposed = false;
  cleanup(() => {
    disposed = true;
  });

  async function search() {
    const term = query().trim();
    if (term.length < 2 || downloading()) return;
    const ticket = ++request;
    matches.set([]);
    loading.set(true);
    status.set(t("Searching AutoEQ…"));
    try {
      const found = await searchAutoEq(term);
      if (disposed || ticket !== request) return;
      matches.set(found.matches.slice(0, 40));
      const summary = !found.matches.length
        ? t("No matching headphones.")
        : found.matches.length > 40
        ? t("Showing 40 results. Enter a more specific model to narrow the list.")
        : t("Choose a target to apply it to this output.");
      status.set(
        found.cached ? t("Using the saved AutoEQ catalog. {summary}", { summary }) : summary,
      );
    } catch (error) {
      if (!disposed && ticket === request) {
        status.set(error instanceof Error ? error.message : t("Could not search AutoEQ."));
      }
    } finally {
      if (!disposed && ticket === request) loading.set(false);
    }
  }

  async function apply(result: AutoEqResult) {
    if (downloading()) return;
    downloading.set(true);
    status.set(t("Loading headphone correction…"));
    const id = p.id;
    try {
      const correction = await loadAutoEq(result);
      if (disposed) return;
      if (profileOutputId() !== id || (Audio.available() && Audio.outputDevice()?.id !== id)) {
        p.close();
        return;
      }
      setOutputProfile(id, { correction });
      p.close();
    } catch (error) {
      if (!disposed) {
        status.set(error instanceof Error ? error.message : t("Could not load this correction."));
      }
    } finally {
      if (!disposed) downloading.set(false);
    }
  }

  return (
    <View style={{ flex: 1, minHeight: 0, padding: 18, gap: 10 }}>
      <View style={[row, { gap: 8 }]}>
        <Input
          testID="autoeq-query"
          accessibilityLabel={t("Headphone model")}
          ref={(node) => scope.claim(node, "input")}
          value={query()}
          placeholder={t("Headphone model")}
          onChange={(event) => {
            query.set(event.value.slice(0, 256));
            request++;
            matches.set([]);
            status.set("");
            loading.set(false);
          }}
          onSubmit={() => void search()}
          style={{
            flex: 1,
            minWidth: 0,
            height: 44,
            paddingHorizontal: 12,
            borderWidth: 1,
            borderColor: ink.rule,
            ...rounding.button,
            backgroundColor: ink.glass,
            ...sunken(),
            color: ink.text,
            caretColor: ink.accent,
            placeholderColor: ink.muted,
          }}
          focusStyle={{ outlineColor: ink.accent, outlineWidth: 2, outlineStyle: "solid" }}
        />
        <Button
          small
          primary
          label={t("Search")}
          id="autoeq-search"
          press={() => void search()}
          disabled={loading() || downloading() || query().trim().length < 2}
        />
      </View>
      <Text
        testID="autoeq-status"
        accessibilityLiveRegion="polite"
        style={[type.meta, { color: ink.secondary }]}
      >
        {status()}
      </Text>
      <Scroll style={{ flex: 1, minHeight: 0 }}>
        <Each of={matches()} key={(result) => result.path}>
          {(result, index) => (
            <Tap
              id={"autoeq-result-" + index()}
              label={`${result().name}, ${result().target}, ${result().measurement}`}
              press={() => void apply(result())}
              disabled={downloading()}
              style={{ padding: 10, borderBottomWidth: 1, borderColor: ink.rule, gap: 3 }}
            >
              <Text style={type.label}>{result().name}</Text>
              <Text style={[type.meta, { color: ink.accent }]}>{result().target}</Text>
              <Text style={[type.meta, { color: ink.secondary }]}>
                {result().measurement} · {result().rig}
              </Text>
            </Tap>
          )}
        </Each>
      </Scroll>
      <View style={row}>
        <Button
          small
          quiet
          label={t("AutoEQ (MIT license)")}
          press={() => void openUrl(autoEqLicense)}
        />
      </View>
    </View>
  );
}
