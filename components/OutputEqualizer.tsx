import { cleanup, computed, effect, openUrl, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { Audio, AudioEvents } from "heya-native";
import { autoEqLicense, type AutoEqResult, loadAutoEq, searchAutoEq } from "../api/autoEq";
import {
  audioOutput,
  outputCorrection,
  outputTone,
  outputToneSaved,
  profileOutputId,
  setOutputProfile,
} from "../store";
import { ink, radius, row, type } from "../theme";
import { Button, Tap } from "./Controls";
import { Modal, modalScope } from "./Modal";

export function OutputDeviceEvents() {
  return <AudioEvents onOutput={(event) => audioOutput.set(event.device ?? null)} />;
}

// The search for headphones is a dialog. It stands outside the equalizer, which
// can close under it.
const picker = signal<string | null>(null);
/** The dialog that OutputEqualizer opens. A view that shows one renders this beside it. */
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
    <>
      {pickerOpen() ? <CorrectionPicker id={picker()!} close={() => picker.set(null)} /> : null}
    </>
  );
}

export function OutputEqualizer(p: { id: string; choosing?: () => void }) {
  const headline = computed(() => {
    const device = audioOutput();
    if (!device) return "No native output detected";
    return [device.name, device.transport].filter(Boolean).join(" · ");
  });
  const toneState = computed(() =>
    outputToneSaved() ? "EQ saved to this output" : "Using default EQ"
  );
  const correctionLabel = computed(() => {
    const correction = outputCorrection();
    return correction ? `${correction.name} · ${correction.target}` : "Off";
  });
  const hasCorrection = computed(() => !!outputCorrection());
  return (
    <View style={{ gap: 8 }}>
      <View style={[row, { flexWrap: "wrap", gap: 8, justifyContent: "space-between" }]}>
        <View style={{ minWidth: 160, flex: 1, gap: 3 }}>
          <Text testID={p.id + "-output"} style={type.label}>{headline()}</Text>
          <Text style={[type.meta, { color: ink.secondary }]}>{toneState()}</Text>
        </View>
        {profileOutputId()
          ? (
            <Button
              small
              id={p.id + "-save"}
              label={outputToneSaved() ? "Use default EQ" : "Save to this output"}
              press={() => {
                const id = profileOutputId();
                if (id) {
                  setOutputProfile(id, {
                    tone: outputToneSaved() ? undefined : outputTone(),
                  });
                }
              }}
            />
          )
          : null}
      </View>
      {profileOutputId()
        ? (
          <View style={[row, { flexWrap: "wrap", gap: 8, justifyContent: "space-between" }]}>
            <View style={{ minWidth: 160, flex: 1, gap: 3 }}>
              <Text style={type.label}>Headphone correction</Text>
              <Text testID={p.id + "-correction"} style={[type.meta, { color: ink.secondary }]}>
                {correctionLabel()}
                {hasCorrection() && !outputCorrection()?.enabled ? " · Off" : ""}
              </Text>
            </View>
            {hasCorrection()
              ? (
                <Button
                  small
                  quiet
                  id={p.id + "-toggle"}
                  label={outputCorrection()?.enabled ? "Turn off" : "Turn on"}
                  press={() => {
                    const id = profileOutputId();
                    const correction = outputCorrection();
                    if (id && correction) {
                      setOutputProfile(id, {
                        correction: { ...correction, enabled: !correction.enabled },
                      });
                    }
                  }}
                />
              )
              : null}
            <Button
              small
              id={p.id + "-choose"}
              label={hasCorrection() ? "Change model" : "Find headphones"}
              press={() => {
                picker.set(profileOutputId());
                p.choosing?.();
              }}
            />
          </View>
        )
        : audioOutput() && !audioOutput()?.stable
        ? (
          <Text style={[type.meta, { color: ink.secondary }]}>
            The system does not identify hardware on this output.
          </Text>
        )
        : null}
    </View>
  );
}

function CorrectionPicker(p: { id: string; close: () => void }) {
  return (
    <Modal
      title="Find headphones"
      label="Find headphones"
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
    status.set("Searching AutoEQ…");
    try {
      const found = await searchAutoEq(term);
      if (disposed || ticket !== request) return;
      matches.set(found.matches.slice(0, 40));
      const summary = !found.matches.length
        ? "No matching headphones."
        : found.matches.length > 40
        ? "Showing 40 results. Enter a more specific model to narrow the list."
        : "Choose a target to apply it to this output.";
      status.set(found.cached ? `Using the saved AutoEQ catalog. ${summary}` : summary);
    } catch (error) {
      if (!disposed && ticket === request) {
        status.set(error instanceof Error ? error.message : "Could not search AutoEQ.");
      }
    } finally {
      if (!disposed && ticket === request) loading.set(false);
    }
  }

  async function apply(result: AutoEqResult) {
    if (downloading()) return;
    downloading.set(true);
    status.set("Loading headphone correction…");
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
        status.set(error instanceof Error ? error.message : "Could not load this correction.");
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
          accessibilityLabel="Headphone model"
          ref={(node) => scope.claim(node, "input")}
          value={query()}
          placeholder="Headphone model"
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
            borderRadius: radius.button,
            backgroundColor: ink.glass,
            color: ink.text,
            caretColor: ink.accent,
            placeholderColor: ink.muted,
          }}
          focusStyle={{ outlineColor: ink.accent, outlineWidth: 2, outlineStyle: "solid" }}
        />
        <Button
          small
          primary
          label="Search"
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
          label="AutoEQ (MIT license)"
          press={() => void openUrl(autoEqLicense)}
        />
      </View>
    </View>
  );
}
