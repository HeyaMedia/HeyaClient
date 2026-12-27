// Everything that changes how music sounds, in one place: the player's sound
// pane and Settings show the same controls.
import { Canvas, cleanup, computed, Text, untracked, View } from "nsh";
import { Slider } from "nsh/base";
import { later, plural, said, t } from "../i18n";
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
  type LoudnessMode,
  loudnessMode,
  loudnessTarget,
  normalize,
  setLoudness,
  setLoudnessTarget,
} from "../preferences";
import {
  center,
  compact,
  curve,
  fill,
  ink,
  radius,
  raised,
  ring,
  rounding,
  row,
  thumbRing,
  type,
} from "../theme";
import { Knob, Segments } from "../pages/settings/controls";
import { Button, Tap, Tip } from "./Controls";
import { chooseHeadphones } from "./OutputEqualizer";
import { correctionResponse, toneResponse } from "./response";

const bassLevels: [string, number][] = [
  [later("Off"), 0],
  [later("Light", "a little, not strong"), 0.33],
  [later("Medium"), 0.66],
  [later("Strong"), 1],
];
const fades = [0, NO_OVERLAP, 2, 4, 6, 8, 12];
const loudnessModes: [string, LoudnessMode | "off"][] = [
  [later("Off"), "off"],
  [later("Track"), "track"],
  [later("Album"), "album"],
  [later("Automatic"), "auto"],
];
const loudnessTargets = [-23, -18, -16, -14, -11];

/** Hold it to hear the music without the equalizer, headphones and bass. */
export function Compare() {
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
        backgroundColor: comparing() ? ink.selected : ink.glass,
        ...raised(),
        opacity: toneShaped() || comparing() ? 1 : 0.31,
        cursor: "pointer",
      }]}
      focusVisibleStyle={ring()}
    >
      <Text style={[type.label, { color: comparing() ? ink.accent : ink.text }]}>
        {comparing() ? t("Original") : t("Compare")}
      </Text>
    </View>
  );
}

const plotHeight = 176;
// The bands are an octave apart, each in the middle of its tenth of the width.
const hertz = (part: number) => 31.25 * 2 ** (part * bands.length - 0.5);
const height = (db: number) =>
  plotHeight / 2 - Math.max(-12, Math.min(12, db)) / 12 * (plotHeight / 2 - 6);

/** The curve of the own equalizer, the headphones and both together, with a
 * slider on every band. */
function Curve() {
  const parts = Array.from({ length: 121 }, (_, i) => i / 120);
  const at = parts.map(hertz);
  const tone = computed(() => {
    const { on, gains } = outputTone();
    return on ? toneResponse(gains, at) : undefined;
  });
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
    { name: t("Your equalizer"), color: ink.accent },
    { name: t("Headphones"), color: ink.muted },
    { name: t("Together"), color: ink.text },
  ];
  const mixed = computed(() => !!tone() && !!headphones());
  return (
    <View style={{ gap: 8 }}>
      <View style={{ height: plotHeight, opacity: comparing() ? 0.35 : 1 }}>
        <Canvas
          style={[fill, { pointerEvents: "none" }]}
          draw={(cx, { width }) => {
            cx.fillStyle = ink.rule;
            for (const db of [12, 6, -6, -12]) cx.fillRect(0, height(db) - 0.5, width, 1);
            cx.fillStyle = ink.muted;
            cx.fillRect(0, height(0) - 0.5, width, 1);
            const trace = (curve: number[]) => {
              cx.beginPath();
              curve.forEach((db, i) =>
                i ? cx.lineTo(parts[i] * width, height(db)) : cx.moveTo(0, height(db))
              );
            };
            const line = (curve: number[] | undefined, color: string, size: number) => {
              if (!curve) return;
              trace(curve);
              cx.strokeStyle = color;
              cx.lineWidth = size;
              cx.lineJoin = "round";
              cx.stroke();
            };
            const all = both();
            if (all) {
              trace(all);
              cx.lineTo(width, height(0));
              cx.lineTo(0, height(0));
              cx.closePath();
              cx.fillStyle = ink.accent;
              cx.globalAlpha = 0.16;
              cx.fill();
              cx.globalAlpha = 1;
            }
            line(headphones(), ink.muted, 1.5);
            if (mixed()) line(all, ink.text, 1.5);
            line(tone(), ink.accent, 2.5);
          }}
        />
        <View style={[fill, { flexDirection: "row" }]}>
          <Each of={bands}>
            {(band, i) => (
              <Slider
                axis="vertical"
                testID={"band-" + band()}
                accessibilityLabel={t("{band} hertz", { band: band() })}
                style={{ flex: 1, minWidth: 0, height: plotHeight }}
                min={-12}
                max={12}
                step={1}
                value={outputTone().gains[i()]}
                onChange={(e) => {
                  if (typeof e.value === "number") setOutputToneBand(i(), e.value);
                }}
                trackStyle={{ height: plotHeight, alignItems: "center" }}
                indicatorStyle={{ width: 6, backgroundColor: ink.clear }}
                rangeStyle={{ backgroundColor: ink.clear }}
                thumbStyle={{
                  boxShadow: ink.thumbShadow,
                  width: 16,
                  height: 12,
                  borderRadius: 6,
                  borderCurve: curve(),
                  backgroundColor: outputTone().on ? ink.accent : ink.muted,
                }}
                thumbClass={thumbRing()}
              />
            )}
          </Each>
        </View>
      </View>
      <View style={{ flexDirection: "row" }}>
        <Each of={bands}>
          {(band, i) => {
            const gain = () => outputTone().gains[i()];
            return (
              <View style={{ flex: 1, minWidth: 0, alignItems: "center", gap: 2 }}>
                <Text style={[type.mono, { fontSize: 10 }]}>{band()}</Text>
                <Text
                  style={[type.time, {
                    fontSize: 10.5,
                    numberOfLines: 1,
                    color: gain() && outputTone().on ? ink.accent : ink.muted,
                  }]}
                >
                  {(gain() > 0 ? "+" : "") + gain() + (compact() ? "" : " dB")}
                </Text>
              </View>
            );
          }}
        </Each>
      </View>
      {mixed()
        ? (
          <View style={[row, { gap: 16, flexWrap: "wrap" }]}>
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

/** A card's name, and what it does now: lit while it changes the sound. */
function Name(p: { name: string; value: string; on: boolean; id?: string }) {
  return (
    <View style={[row, { gap: 10, minWidth: 0 }]}>
      <Text role="header" style={type.label}>{p.name}</Text>
      <Text
        testID={p.id}
        style={[type.label, {
          flex: 1,
          minWidth: 0,
          textAlign: "right",
          numberOfLines: 1,
          color: p.on ? ink.accent : ink.muted,
        }]}
      >
        {p.value}
      </Text>
    </View>
  );
}
const card = {
  flexGrow: 1,
  flexShrink: 1,
  flexBasis: 300,
  minWidth: 0,
  gap: 10,
  padding: 14,
  get borderRadius() {
    return radius.card;
  },
  get borderCurve() {
    return curve();
  },
  get backgroundColor() {
    return ink.frame;
  },
} as const;
const note = [type.meta, { fontSize: 12.5, lineHeight: 17 }] as const;

function EqualizerCard(p: { prefix: string }) {
  const tone = outputTone;
  return (
    <View style={[card, { flexBasis: "100%" }]}>
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <View style={{ flex: 1, minWidth: 120 }}>
          <Text role="header" style={type.label}>{t("Equalizer")}</Text>
        </View>
        <Button
          small
          quiet
          id={p.prefix + "equalizer-reset"}
          label={t("Reset")}
          disabled={tone().gains.every((gain) => !gain)}
          press={() => setOutputTone({ ...tone(), preset: t("Flat"), gains: presets.Flat })}
        />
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
        <Each
          of={[...Object.keys(presets), ...(tone().preset === "Custom" ? [later("Custom")] : [])]}
        >
          {(name) => {
            const on = () => tone().on && tone().preset === name();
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
                  minHeight: 32,
                  paddingHorizontal: 13,
                  ...rounding.button,
                  borderWidth: 1,
                  borderColor: on() ? ink.accent : ink.rule,
                  backgroundColor: on() ? ink.selected : ink.clear,
                }]}
              >
                <Text
                  style={[type.label, { fontSize: 12.5, color: on() ? ink.accent : ink.text }]}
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
            <Text style={[note, { flex: 1, minWidth: 180 }]}>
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

function HeadphonesCard(p: { prefix: string; choosing?: () => void; chosen?: () => void }) {
  const chosen = computed(() => !!outputCorrection());
  const known = computed(() => !!profileOutputId());
  const on = () => !!outputCorrection()?.enabled;
  const place = () => inBrowser ? t("this browser") : outputName() ?? t("this output");
  return (
    <View style={card}>
      <Name
        id={p.prefix + "headphones"}
        name={t("Headphones")}
        value={outputCorrection()
          ? outputCorrection()!.name + (on() ? "" : " · " + t("Off"))
          : t("None chosen")}
        on={on()}
      />
      <Text style={note}>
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
              quiet={chosen()}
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
                    quiet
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
      <View
        role="switch"
        testID={p.prefix + "crossfeed"}
        focusable
        accessibilityLabel={t("Headphone crossfeed")}
        accessibilityState={{ selected: crossfeed(), checked: crossfeed() }}
        onPress={() => crossfeed.update((v) => !v)}
        focusVisibleStyle={ring()}
        style={[row, {
          gap: 12,
          paddingTop: 10,
          borderTopWidth: 1,
          borderColor: ink.rule,
          cursor: "pointer",
        }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={type.label}>{t("Crossfeed")}</Text>
          <Text style={note}>{t("Softens hard left and right, as speakers do.")}</Text>
        </View>
        <Knob on={crossfeed()} />
      </View>
    </View>
  );
}

function BassCard(p: { prefix: string }) {
  const level = () =>
    bassLevels.reduce((best, b) =>
      Math.abs(b[1] - bass()) < Math.abs(best[1] - bass()) ? b : best
    )[0];
  return (
    <View style={{ gap: 10 }}>
      <Name name={t("Bass boost")} value={said(level())} on={bass() > 0} />
      <Segments
        id={p.prefix + "bass"}
        name={t("Bass boost")}
        options={bassLevels.map((b) => b[0])}
        value={level()}
        choose={(v) => bass.set(bassLevels.find((b) => b[0] === v)?.[1] ?? 0)}
      />
      <Text style={note}>{t("Reinforces deep bass without lifting vocals.")}</Text>
    </View>
  );
}

function CrossfadeCard(p: { prefix: string }) {
  const say = (seconds: number) =>
    !seconds ? later("Automatic") : seconds > NO_OVERLAP ? String(seconds) : later("Off");
  return (
    <View style={{ gap: 10 }}>
      <Name
        name={t("Crossfade")}
        value={fixedFade()
          ? plural(fixedFade(), "{n} seconds", "{n} seconds")
          : said(say(crossfade()))}
        on={fixedFade() > 0}
      />
      <Segments
        id={p.prefix + "crossfade"}
        name={t("Crossfade")}
        options={fades.map(say)}
        value={say(crossfade())}
        choose={(v) => crossfade.set(fades.find((seconds) => say(seconds) === v) ?? 0)}
      />
      <Text style={note}>
        {t(
          "Automatic leaves out silence and starts the next song where both together are as loud as one. A number always fades for that many seconds. Off plays one song after the other, without a gap or a fade. An album in its order always plays that way.",
        )}
      </Text>
    </View>
  );
}

function LoudnessCard(p: { prefix: string }) {
  const mode = () => loudnessModes.find((m) => m[1] === (normalize() ? loudnessMode() : "off"))![0];
  return (
    <View style={[card, { flexBasis: "100%" }]}>
      <Name
        name={t("Volume leveling")}
        value={normalize() ? `${said(mode())} · ${loudnessTarget()} LUFS` : t("Off")}
        on={normalize()}
      />
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Segments
          id={p.prefix + "loudness"}
          name={t("Volume leveling")}
          options={loudnessModes.map((m) => m[0])}
          value={mode()}
          choose={(v) => setLoudness(loudnessModes.find((m) => m[0] === v)?.[1] ?? "auto")}
        />
        {normalize()
          ? (
            <Segments
              id={p.prefix + "loudness-target"}
              name={t("Target level in LUFS")}
              options={loudnessTargets.map(String)}
              value={String(loudnessTarget())}
              choose={(v) => setLoudnessTarget(Number(v))}
            />
          )
          : null}
      </View>
      <Text style={note}>
        {t(
          "Plays songs at a similar volume. Automatic keeps an album's own balance while you play it in order. A higher level is louder; quiet songs rise only as far as their peaks allow.",
        )}
      </Text>
    </View>
  );
}

/** The controls. `prefix` keeps the IDs of the pane and Settings apart. */
export function SoundControls(p: {
  prefix: string;
  /** Before the dialog for headphones opens, and after it closed. */
  choosing?: () => void;
  chosen?: () => void;
}) {
  const prefix = untracked(() => p.prefix);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      <EqualizerCard prefix={prefix} />
      <HeadphonesCard prefix={prefix} choosing={p.choosing} chosen={p.chosen} />
      <View style={[card, { gap: 18 }]}>
        {inBrowser ? null : <BassCard prefix={prefix} />}
        <CrossfadeCard prefix={prefix} />
      </View>
      <LoudnessCard prefix={prefix} />
    </View>
  );
}
