// Everything that changes how music sounds, in one place: the player's sound
// pane and Settings show the same controls.
import {
  Canvas,
  cleanup,
  computed,
  type JSX,
  signal,
  Text,
  untracked,
  View,
  type ViewStyle,
} from "nsh";
import { Slider } from "nsh/base";
import { later, said, t } from "../i18n";
import { inBrowser } from "../player/audio";
import {
  audioOutput,
  bands,
  crossfade,
  fixedFade,
  NO_OVERLAP,
  outputCorrection,
  outputName,
  outputTone,
  outputToneSaved,
  presets,
  profileOutputId,
  setOutputProfile,
  setOutputTone,
  setOutputToneBand,
  toneShaped,
} from "../player/sound";
import {
  bass,
  comparing,
  crossfeed,
  djMixing,
  type LoudnessMode,
  loudnessMode,
  loudnessTarget,
  normalize,
  setLoudness,
  setLoudnessTarget,
} from "../preferences";
import { center, curve, fill, ink, raised, ring, rounding, row, thumbRing, type } from "../theme";
import { Knob, Segments } from "../pages/settings/controls";
import { toneScope } from "./ArtTone";
import { Button, Tap, Tip } from "./Controls";
import { Icon } from "./Icon";
import { chooseHeadphones } from "./OutputEqualizer";
import { correctionResponse, toneResponse } from "./response";

const bassLevels: [string, number][] = [
  [later("Off"), 0],
  [later("Light", "a little, not strong"), 0.33],
  [later("Medium"), 0.66],
  [later("Strong"), 1],
];
const fades = [2, 4, 6, 8, 12];
/** What Seconds starts with. */
const usualFade = 6;
const loudnessModes: [string, LoudnessMode | "off"][] = [
  [later("Off"), "off"],
  [later("Track"), "track"],
  [later("Album"), "album"],
  [later("Automatic"), "auto"],
];
const loudnessTargets = [-23, -18, -16, -14, -11];

/** Hold it to hear the music without the equalizer, headphones and bass. */
export function Compare() {
  const tone = toneScope();
  let held = false;
  const end = () => {
    held = false;
    comparing.set(false);
  };
  cleanup(() => comparing.set(false));
  return (
    <View
      testID="sound-compare"
      role="button"
      focusable={toneShaped() || comparing()}
      disabled={!toneShaped() && !comparing()}
      accessibilityLabel={t("Compare with the original sound")}
      accessibilityState={{ selected: comparing(), disabled: !toneShaped() && !comparing() }}
      tooltip={<Tip label={t("Hold to hear the original sound")} />}
      onPressDown={() => {
        held = true;
        comparing.set(true);
      }}
      onPressUp={end}
      onMouseLeave={() => {
        if (held) end();
      }}
      style={[center, {
        minHeight: 39,
        paddingHorizontal: 14,
        ...rounding.button,
        backgroundColor: comparing() ? tone().selected : ink.glass,
        ...raised(),
        opacity: toneShaped() || comparing() ? 1 : 0.31,
        cursor: "pointer",
      }]}
      focusVisibleStyle={ring()}
    >
      <Text style={[type.label, { color: comparing() ? tone().accent : ink.text }]}>
        {comparing() ? t("Original") : t("Compare")}
      </Text>
    </View>
  );
}

const plotHeight = 156;
/** Room for the marks of the scale, left of the curve. */
const scaleWidth = 30;
// The bands are an octave apart, each in the middle of its tenth of the width.
const hertz = (part: number) => 31.25 * 2 ** (part * bands.length - 0.5);
const height = (db: number) =>
  plotHeight / 2 - Math.max(-12, Math.min(12, db)) / 12 * (plotHeight / 2 - 9);
const decibels = (db: number) => (db > 0 ? "+" : db < 0 ? "−" : "") + Math.abs(db);

/** The curve of the own equalizer, the headphones and both together, with a
 * handle on every band. A handle says its decibels while it is held. */
function Curve() {
  const color = toneScope();
  const parts = Array.from({ length: 121 }, (_, i) => i / 120);
  const at = parts.map(hertz);
  const own = computed(() => toneResponse(outputTone().gains, at));
  const tone = computed(() => outputTone().on ? own() : undefined);
  const headphones = computed(() => {
    const correction = outputCorrection();
    return correction?.enabled ? correctionResponse(correction.profile, at) : undefined;
  });
  const both = computed(() => {
    const own = tone();
    const theirs = headphones();
    return own && theirs ? own.map((db, i) => db + theirs[i]) : own ?? theirs;
  });
  const lines = (): { name: string; color: string }[] => [
    { name: t("Your equalizer"), color: color().accent },
    { name: t("Headphones"), color: ink.muted },
    { name: t("Together"), color: ink.text },
  ];
  const mixed = computed(() => !!tone() && !!headphones());
  return (
    <View style={{ gap: 6 }}>
      <View style={{ height: plotHeight, flexDirection: "row", opacity: comparing() ? 0.35 : 1 }}>
        <View style={{ width: scaleWidth }}>
          {[12, 0, -12].map((db) => (
            <Text
              style={[type.time, {
                position: "absolute",
                top: height(db) - 7,
                fontSize: 10,
                lineHeight: 14,
                color: ink.muted,
              }]}
            >
              {db ? decibels(db) : "0 dB"}
            </Text>
          ))}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Canvas
            style={[fill, { pointerEvents: "none" }]}
            draw={(cx, { width }) => {
              const accent = color().accent;
              cx.fillStyle = ink.rule;
              for (const db of [12, 6, -6, -12]) cx.fillRect(0, height(db) - 0.5, width, 1);
              cx.fillStyle = ink.muted;
              cx.globalAlpha = 0.6;
              cx.fillRect(0, height(0) - 0.5, width, 1);
              cx.globalAlpha = 1;
              const trace = (curve: number[]) => {
                cx.beginPath();
                curve.forEach((db, i) =>
                  i ? cx.lineTo(parts[i] * width, height(db)) : cx.moveTo(0, height(db))
                );
              };
              const line = (
                curve: number[] | undefined,
                stroke: string,
                size: number,
                alpha = 1,
              ) => {
                if (!curve) return;
                trace(curve);
                cx.strokeStyle = stroke;
                cx.lineWidth = size;
                cx.lineJoin = "round";
                cx.globalAlpha = alpha;
                cx.stroke();
                cx.globalAlpha = 1;
              };
              const all = both();
              if (all) {
                // Deep where the sound changes much, and clear at 0 dB.
                const wash = cx.createLinearGradient(0, 0, 0, plotHeight);
                wash.addColorStop(0, accent + "8c");
                wash.addColorStop(0.5, accent + "14");
                wash.addColorStop(1, accent + "8c");
                trace(all);
                cx.lineTo(width, height(0));
                cx.lineTo(0, height(0));
                cx.closePath();
                cx.fillStyle = wash;
                cx.fill();
              }
              line(headphones(), ink.muted, 1.5);
              if (mixed()) line(all, ink.text, 1.5);
              if (!tone()) line(own(), ink.muted, 1.5, 0.6);
              line(tone(), accent, 7, 0.2);
              line(tone(), accent, 2.5);
            }}
          />
          <View style={[fill, { flexDirection: "row" }]}>
            <Each of={bands}>
              {(band, i) => {
                const gain = () => outputTone().gains[i()];
                return (
                  <Slider
                    axis="vertical"
                    testID={"band-" + band()}
                    accessibilityLabel={t("{band} hertz", { band: band() })}
                    style={{ flex: 1, minWidth: 0, height: plotHeight, cursor: "pointer" }}
                    min={-12}
                    max={12}
                    step={1}
                    value={gain()}
                    onChange={(e) => {
                      if (typeof e.value === "number") setOutputToneBand(i(), e.value);
                    }}
                    trackStyle={{ height: plotHeight, alignItems: "center" }}
                    indicatorStyle={{ width: 6, backgroundColor: ink.clear }}
                    rangeStyle={{ backgroundColor: ink.clear }}
                    thumbStyle={{
                      boxShadow: ink.thumbShadow,
                      width: 18,
                      height: 18,
                      borderRadius: 9,
                      borderWidth: 3,
                      borderColor: outputTone().on ? color().accent : ink.muted,
                      backgroundColor: ink.page,
                    }}
                    thumbClass={thumbRing()}
                    renderThumb={() => (
                      <View
                        class="opacity-0 group-hover:opacity-100 group-data-dragging:opacity-100 group-focus-visible:opacity-100"
                        style={[center, {
                          position: "absolute",
                          // Above the handle, or below it where the plot ends.
                          top: gain() > 7 ? 19 : -29,
                          left: -20,
                          width: 52,
                          height: 22,
                          ...rounding.button,
                          backgroundColor: ink.page,
                          borderWidth: 1,
                          borderColor: ink.rule,
                        }]}
                      >
                        <Text style={[type.time, { fontSize: 11 }]}>
                          {decibels(gain()) + " dB"}
                        </Text>
                      </View>
                    )}
                  />
                );
              }}
            </Each>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: "row", paddingLeft: scaleWidth }}>
        <Each of={bands}>
          {(band, i) => (
            <Text
              style={[type.mono, {
                flex: 1,
                minWidth: 0,
                textAlign: "center",
                fontSize: 10,
                letterSpacing: 0,
                color: outputTone().gains[i()] && outputTone().on ? color().accent : ink.muted,
              }]}
            >
              {band()}
            </Text>
          )}
        </Each>
      </View>
      {mixed()
        ? (
          <View style={[row, { gap: 16, flexWrap: "wrap", paddingLeft: scaleWidth }]}>
            <Each of={lines()} key={(l) => l.name}>
              {(l) => (
                <View style={[row, { gap: 6 }]}>
                  <View
                    style={{ width: 14, height: 3, borderRadius: 2, backgroundColor: l().color }}
                  />
                  <Text style={[type.meta, { fontSize: 12 }]}>{l().name}</Text>
                </View>
              )}
            </Each>
          </View>
        )
        : null}
    </View>
  );
}

// The parts stand under each other on the pane itself, with a line between them.
const part = (): ViewStyle => ({
  gap: 10,
  paddingVertical: 14,
  borderTopWidth: 1,
  borderColor: ink.rule,
});
const note = () => [type.meta, { fontSize: 12.5, lineHeight: 17 }];

/** A name with its choice beside it, or below it where there is no room. */
function Line(p: { name: string; children: JSX.Element }) {
  return (
    <View style={[row, { gap: 10, flexWrap: "wrap", justifyContent: "space-between" }]}>
      <Text role="header" style={type.label}>{p.name}</Text>
      {p.children}
    </View>
  );
}

/** The parts that are open. They stay so while the pane is closed. */
const unfolded = signal<string[]>([]);

/** A part that is seldom changed: its name and its value, and the rest on a press. */
function Fold(p: {
  id: string;
  name: string;
  value: string;
  on: boolean;
  /** Open for good, without a button. */
  all?: boolean;
  /** The value shows in the open part already. */
  inside?: boolean;
  children: JSX.Element;
}) {
  const tone = toneScope();
  const id = untracked(() => p.id);
  const open = computed(() => !!p.all || unfolded().includes(id));
  const head = () => (
    <>
      <Text role="header" style={type.label}>{p.name}</Text>
      <Text
        testID={id}
        style={[type.label, {
          flex: 1,
          minWidth: 0,
          textAlign: "right",
          fontSize: 13,
          numberOfLines: 1,
          color: p.on ? tone().accent : ink.muted,
        }]}
      >
        {open() && p.inside ? "" : p.value}
      </Text>
    </>
  );
  return (
    <View style={part()}>
      {p.all ? <View style={[row, { gap: 10 }]}>{head()}</View> : (
        <Tap
          id={id + "-fold"}
          label={p.name + ", " + p.value}
          selected={open()}
          press={() =>
            unfolded.update((ids) => open() ? ids.filter((other) => other !== id) : [...ids, id])}
          hover={{ backgroundColor: ink.hover }}
          style={[row, {
            gap: 10,
            minHeight: 36,
            marginHorizontal: -8,
            marginVertical: -8,
            paddingHorizontal: 8,
            ...rounding.button,
          }]}
        >
          {head()}
          <View style={{ transform: [{ rotate: open() ? "90deg" : "0deg" }] }}>
            <Icon name="right" size={12} color={ink.muted} />
          </View>
        </Tap>
      )}
      {open() ? p.children : null}
    </View>
  );
}

function EqualizerPart(p: { prefix: string }) {
  const tone = outputTone;
  const color = toneScope();
  const flat = () => tone().gains.every((gain) => !gain);
  // A curve drawn by hand carries its name in the language of that day.
  const preset = () =>
    presets[tone().preset] ? tone().preset : flat() ? later("Flat") : later("Custom");
  return (
    <View style={[part(), { borderTopWidth: 0 }]}>
      <View style={[row, { gap: 10, minHeight: 39 }]}>
        <Text role="header" style={[type.label, { flex: 1, minWidth: 0 }]}>{t("Equalizer")}</Text>
        {flat() ? null : (
          <Button
            small
            quiet
            id={p.prefix + "equalizer-reset"}
            label={t("Reset")}
            press={() => setOutputTone({ ...tone(), preset: later("Flat"), gains: presets.Flat })}
          />
        )}
        <Tap
          id={p.prefix + "equalizer-power"}
          label={tone().on ? t("Turn the equalizer off") : t("Turn the equalizer on")}
          selected={tone().on}
          press={() => setOutputTone({ ...tone(), on: !tone().on })}
          hover={{ opacity: 0.85 }}
          style={{ borderRadius: 12, borderCurve: curve() }}
        >
          <Knob on={tone().on} />
        </Tap>
      </View>
      <View style={[row, { flexWrap: "wrap", gap: 6 }]}>
        <Each of={[...Object.keys(presets), ...(preset() === "Custom" ? [later("Custom")] : [])]}>
          {(name) => {
            const on = () => tone().on && preset() === name();
            return (
              <Tap
                id={p.prefix + "preset-" + name()}
                label={said(name())}
                selected={on()}
                press={() =>
                  setOutputTone({
                    on: true,
                    preset: name(),
                    gains: presets[name()] ?? tone().gains,
                  })}
                hover={{ backgroundColor: ink.hover }}
                style={[center, {
                  minHeight: 30,
                  paddingHorizontal: 11,
                  ...rounding.button,
                  backgroundColor: on() ? color().selected : ink.hover,
                }]}
              >
                <Text
                  style={[type.label, {
                    fontSize: 12.5,
                    color: on() ? color().accent : ink.secondary,
                  }]}
                >
                  {said(name())}
                </Text>
              </Tap>
            );
          }}
        </Each>
      </View>
      <Curve />
      {profileOutputId()
        ? (
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Text style={[note(), { flex: 1, minWidth: 140 }]}>
              {outputToneSaved()
                ? t("Plays on {name} only.", { name: outputName() ?? t("this output") })
                : t("Plays on every output.")}
            </Text>
            <Button
              small
              quiet
              id={p.prefix + "equalizer-save"}
              label={outputToneSaved()
                ? t("Use one for every output")
                : t("Keep one for this output")}
              press={() => {
                const id = profileOutputId();
                if (id) {
                  setOutputProfile(id, { tone: outputToneSaved() ? undefined : outputTone() });
                }
              }}
            />
          </View>
        )
        : null}
    </View>
  );
}

function HeadphonesPart(
  p: { prefix: string; all?: boolean; choosing?: () => void; chosen?: () => void },
) {
  const chosen = computed(() => !!outputCorrection());
  const known = computed(() => !!profileOutputId());
  const on = () => !!outputCorrection()?.enabled;
  const place = () => inBrowser ? t("this browser") : outputName() ?? t("this output");
  return (
    <Fold
      id={p.prefix + "headphones"}
      name={t("Headphones")}
      value={outputCorrection()
        ? outputCorrection()!.name + (on() ? "" : " · " + t("Off"))
        : t("None chosen")}
      on={on()}
      all={p.all}
    >
      <Text style={note()}>
        {!known()
          ? audioOutput()
            ? t(
              "The system does not identify the hardware on this output, so it cannot keep a model.",
            )
            : t("No audio output was found.")
          : outputCorrection()
          ? t("Corrects this model on {place}, towards {target}. Your equalizer comes on top.", {
            place: place(),
            target: outputCorrection()!.target,
          })
          : t("Heya can even out the sound of your headphones on {place}.", { place: place() })}
      </Text>
      {known()
        ? (
          <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
            <Button
              small
              id={p.prefix + "headphones-choose"}
              label={chosen() ? t("Change…") : t("Choose your headphones…")}
              press={() => {
                chooseHeadphones(p.chosen);
                p.choosing?.();
              }}
            />
            {chosen()
              ? (
                <>
                  <Button
                    small
                    id={p.prefix + "headphones-power"}
                    label={on() ? t("Turn off") : t("Turn on")}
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
                  <Button
                    small
                    quiet
                    id={p.prefix + "headphones-remove"}
                    label={t("Remove")}
                    press={() => {
                      const id = profileOutputId();
                      if (id) setOutputProfile(id, { correction: undefined });
                    }}
                  />
                </>
              )
              : null}
          </View>
        )
        : null}
    </Fold>
  );
}

function CrossfeedPart(p: { prefix: string }) {
  return (
    <View
      role="switch"
      testID={p.prefix + "crossfeed"}
      focusable
      accessibilityLabel={t("Headphone crossfeed")}
      accessibilityState={{ selected: crossfeed(), checked: crossfeed() }}
      onPress={() => crossfeed.update((v) => !v)}
      focusVisibleStyle={ring()}
      style={[part(), row, { gap: 12, cursor: "pointer" }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={type.label}>{t("Crossfeed")}</Text>
        <Text style={note()}>{t("Softens hard left and right, as speakers do.")}</Text>
      </View>
      <Knob on={crossfeed()} />
    </View>
  );
}

function BassPart(p: { prefix: string }) {
  const level = () =>
    bassLevels.reduce((best, b) =>
      Math.abs(b[1] - bass()) < Math.abs(best[1] - bass()) ? b : best
    )[0];
  return (
    <View style={part()}>
      <Line name={t("Bass boost")}>
        <Segments
          id={p.prefix + "bass"}
          name={t("Bass boost")}
          options={bassLevels.map((b) => b[0])}
          value={level()}
          choose={(v) => bass.set(bassLevels.find((b) => b[0] === v)?.[1] ?? 0)}
        />
      </Line>
    </View>
  );
}

const fadeKinds: string[] = [later("Automatic"), later("Off"), later("Seconds")];
const fadeNotes = [
  later("Each song flows into the next where the two fit together."),
  later("One song after the other, without a gap or a fade."),
  later("Fades every song into the next, except in an album played in its order."),
];

function CrossfadePart(p: { prefix: string }) {
  const kind = () => fixedFade() ? 2 : crossfade() ? 1 : 0;
  return (
    <View style={part()}>
      <Line name={t("Crossfade")}>
        <Segments
          id={p.prefix + "crossfade"}
          name={t("Crossfade")}
          options={fadeKinds}
          value={fadeKinds[kind()]}
          choose={(v) => {
            const chosen = fadeKinds.indexOf(v);
            if (chosen !== kind()) crossfade.set([0, NO_OVERLAP, usualFade][chosen] ?? 0);
          }}
        />
      </Line>
      {fixedFade()
        ? (
          <View style={[row, { justifyContent: "flex-end" }]}>
            <Segments
              id={p.prefix + "crossfade"}
              name={t("Seconds")}
              options={fades.map(String)}
              value={String(fixedFade())}
              choose={(v) => crossfade.set(Number(v))}
            />
          </View>
        )
        : null}
      <Text style={note()}>{said(fadeNotes[kind()])}</Text>
      {kind() === 0 && !inBrowser
        ? (
          <View
            role="switch"
            testID={p.prefix + "dj-mixing"}
            focusable
            accessibilityLabel={t("DJ mixing")}
            accessibilityState={{ selected: djMixing(), checked: djMixing() }}
            onPress={() => djMixing.update((v) => !v)}
            focusVisibleStyle={ring()}
            style={[row, { gap: 12, cursor: "pointer" }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={type.label}>{t("DJ mixing")}</Text>
              <Text style={note()}>
                {t(
                  "Mixes songs beat on beat when their tempos fit. Other songs follow each other as usual.",
                )}
              </Text>
            </View>
            <Knob on={djMixing()} />
          </View>
        )
        : null}
    </View>
  );
}

const loudnessNotes: Record<LoudnessMode | "off", string> = {
  off: later("Every song plays as loud as it was made."),
  track: later("Every song plays about equally loud."),
  album: later("Albums play equally loud, and their quiet songs stay quiet."),
  auto: later("Songs play equally loud. An album in its order keeps its own balance."),
};

function LoudnessPart(p: { prefix: string; all?: boolean }) {
  const mode = () => normalize() ? loudnessMode() : "off";
  const name = () => loudnessModes.find((m) => m[1] === mode())![0];
  return (
    <Fold
      id={p.prefix + "leveling"}
      name={t("Volume leveling")}
      value={normalize() ? `${said(name())} · ${loudnessTarget()} LUFS` : t("Off")}
      on={normalize()}
      all={p.all}
      inside
    >
      <Segments
        id={p.prefix + "loudness"}
        name={t("Volume leveling")}
        options={loudnessModes.map((m) => m[0])}
        value={name()}
        choose={(v) => setLoudness(loudnessModes.find((m) => m[0] === v)?.[1] ?? "auto")}
      />
      <Text style={note()}>{said(loudnessNotes[mode()])}</Text>
      {normalize()
        ? (
          <View style={[row, { gap: 10, flexWrap: "wrap", justifyContent: "space-between" }]}>
            <Text style={note()}>{t("Target level in LUFS")}</Text>
            <Segments
              id={p.prefix + "loudness-target"}
              name={t("Target level in LUFS")}
              options={loudnessTargets.map(String)}
              value={String(loudnessTarget())}
              choose={(v) => setLoudnessTarget(Number(v))}
            />
          </View>
        )
        : null}
    </Fold>
  );
}

/** The controls. `prefix` keeps the IDs of the pane and Settings apart. */
export function SoundControls(p: {
  prefix: string;
  /** Nothing is folded: a page has the room. */
  all?: boolean;
  /** Before the dialog for headphones opens, and after it closed. */
  choosing?: () => void;
  chosen?: () => void;
}) {
  const prefix = untracked(() => p.prefix);
  return (
    <View>
      <EqualizerPart prefix={prefix} />
      {inBrowser ? null : <BassPart prefix={prefix} />}
      <CrossfadePart prefix={prefix} />
      <HeadphonesPart prefix={prefix} all={p.all} choosing={p.choosing} chosen={p.chosen} />
      <CrossfeedPart prefix={prefix} />
      <LoudnessPart prefix={prefix} all={p.all} />
    </View>
  );
}
