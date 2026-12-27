// The voices of the radio host side by side: each speaks at a press, and any other name can be typed.
import { cleanup, computed, signal, Text, untracked, View, type ViewRef } from "nsh";
import { RadioGroup } from "nsh/base";
import { later, plural, said, t, tx } from "../../i18n";
import type { HostVoice } from "../../api/radioHost";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Spinner } from "../../components/StartRing";
import { languageName } from "../../library";
import { stopTrial, trialText, trialWaits, triedVoice, tryVoice } from "../../player/RadioHost";
import { center, eases, ink, radius, rounding, row, type } from "../../theme";
import { Field } from "../admin/parts";
import { Segment } from "./controls";

/**
 * Names from the list are words, such as "marin", or have a title of their own. Any other name
 * stays as it was typed.
 */
export function voiceName(voice: string, list: HostVoice[]) {
  const one = list.find((x) => x.name === voice);
  return one ? one.title ?? voice[0]!.toUpperCase() + voice.slice(1) : voice;
}

/** The name with its mark, such as "Halo (F)". One whose sound nobody describes has no mark. */
export function markedVoice(voice: string, list: HostVoice[]) {
  const name = voiceName(voice, list);
  const gender = list.find((x) => x.name === voice)?.gender;
  return gender === "feminine"
    ? tx("F is short for female", "{voice} (F)", { voice: name })
    : gender === "masculine"
    ? tx("M is short for male", "{voice} (M)", { voice: name })
    : name;
}

/** The same for a screen reader, which would read out a letter. */
export function spokenVoice(voice: string, list: HostVoice[]) {
  const name = voiceName(voice, list);
  const gender = list.find((x) => x.name === voice)?.gender;
  return gender === "feminine"
    ? t("{voice}, female voice", { voice: name })
    : gender === "masculine"
    ? t("{voice}, male voice", { voice: name })
    : name;
}

const accents: Record<NonNullable<HostVoice["accent"]>, string> = {
  argentine: later("Argentine", "the accent of a voice"),
  australian: later("Australian", "the accent of a voice"),
  brazilian: later("Brazilian", "the accent of a voice"),
  british: later("British", "the accent of a voice"),
  egyptian: later("Egyptian", "the accent of a voice"),
  filipino: later("Filipino", "the accent of a voice"),
  indian: later("Indian", "the accent of a voice"),
  irish: later("Irish", "the accent of a voice"),
  mexican: later("Mexican", "the accent of a voice"),
  north_american: later("North American", "the accent of a voice"),
  southern_us: later("Southern U.S.", "the accent of a voice"),
  spain: later("Spain", "the accent of a voice"),
};

/** Five of them stand side by side on the settings page. */
const wide = 137;

export function VoicePicker(
  p: {
    list: HostVoice[];
    /** Null: the suggested voice speaks. */
    value: string | null;
    /** The first choice, which takes the voice that somebody else suggests. */
    suggestion?: { label: string; voice: string };
    choose: (voice: string | null) => void;
    language: string;
    character?: string;
  },
) {
  let group: ViewRef | undefined;
  cleanup(stopTrial);
  const all = signal(false);
  const typed = signal("");
  const other = computed(() => typed().trim());
  // Read once: the entries may be made anew at each reading.
  const list = computed(() => p.list);
  /** The voices for the language of the host, and those that fit every language. */
  const near = (one: HostVoice) => !one.language || one.language === p.language.split("-")[0];
  const known = computed(() => {
    // OpenAI has no voices for some languages. Its English ones speak them too.
    const own = list().some((one) => one.language && near(one));
    return list().filter((one) => near(one) || !own && one.language === "en");
  });
  const shown = computed(() => {
    const some = all() ? list() : known();
    const now = p.value;
    if (!now || some.some((one) => one.name === now)) return some;
    const one = list().find((x) => x.name === now);
    return [
      one ?? { name: now, title: null, language: null, gender: null, accent: null },
      ...some,
    ];
  });
  const hidden = computed(() => list().length - known().length);
  const hear = (voice: string) =>
    void tryVoice(voice, untracked(() => p.language), untracked(() => p.character));
  const player = (voice: () => string, id: string, about: () => string) => {
    const tried = () => triedVoice() === voice();
    return (
      <Tap
        id={id}
        label={tried() ? t("Stop") : t("Play")}
        about={about()}
        tip
        selected={tried()}
        press={() => hear(untracked(voice))}
        style={[center, { width: 44, height: 44, borderRadius: radius.round }]}
      >
        {tried() && trialWaits() ? <Spinner size={18} /> : (
          <Icon
            name={tried() ? "stop" : "play"}
            size={17}
            color={tried() ? ink.accent : ink.secondary}
          />
        )}
      </Tap>
    );
  };
  /** One voice. The rest of its width is for the button that lets it speak. */
  const tile = (
    o: {
      id: string;
      name: () => string;
      /** The name for a screen reader. */
      spoken: () => string;
      about: () => string;
      aboutSpoken?: () => string;
      voice: () => string;
      on: () => boolean;
      width: number;
      choose: () => void;
    },
  ) => (
    <View
      style={[row, eases(), {
        width: o.width,
        height: 52,
        ...rounding.button,
        backgroundColor: o.on() ? ink.selected : ink.raised,
      }]}
    >
      <Segment
        label={[t("Voice") + ": " + o.spoken(), (o.aboutSpoken ?? o.about)()].filter(Boolean).join(
          ", ",
        )}
        id={"radio-host-voice-" + o.id}
        on={o.on()}
        choose={o.choose}
        group={() => group}
        style={{
          width: o.width - 44,
          height: 52,
          paddingLeft: 14,
          justifyContent: "center",
          ...rounding.button,
        }}
      >
        <Text style={[type.label, { numberOfLines: 1, color: o.on() ? ink.accent : ink.text }]}>
          {o.name()}
        </Text>
        {o.about()
          ? (
            <Text style={[type.meta, { fontSize: 12, numberOfLines: 1, marginRight: -10 }]}>
              {o.about()}
            </Text>
          )
          : null}
      </Segment>
      {player(o.voice, "radio-host-try-" + o.id, o.spoken)}
    </View>
  );
  return (
    <View style={{ gap: 12 }}>
      <RadioGroup
        ref={(node) => {
          group = node;
        }}
        accessibilityLabel={t("Voice")}
        axis="horizontal"
        style={[row, { flexWrap: "wrap", gap: 8 }]}
      >
        {p.suggestion
          ? tile({
            id: "suggested",
            name: () => p.suggestion!.label,
            spoken: () => p.suggestion!.label,
            about: () => markedVoice(p.suggestion!.voice, list()),
            aboutSpoken: () => spokenVoice(p.suggestion!.voice, list()),
            voice: () => p.suggestion!.voice,
            on: () => !p.value,
            width: 2 * wide + 8,
            choose: () => p.choose(null),
          })
          : null}
        <Each of={shown()} key={(one) => one.name}>
          {(one) =>
            tile({
              id: untracked(one).name,
              name: () => markedVoice(one().name, list()),
              spoken: () => spokenVoice(one().name, list()),
              about: () =>
                one().language && !near(one())
                  ? languageName(one().language!)
                  : said(accents[one().accent!]) ?? "",
              voice: () => one().name,
              on: () => p.value === one().name,
              // An ID is longer than a name.
              width: list().some((x) => x.name === untracked(one).name) ? wide : 2 * wide + 8,
              choose: () => p.choose(untracked(one).name),
            })}
        </Each>
      </RadioGroup>
      {hidden() > 0 && !all()
        ? (
          <View style={row}>
            <Button
              small
              id="radio-host-voices-more"
              label={plural(hidden(), "Show {n} more voice", "Show {n} more voices")}
              press={() => all.set(true)}
            />
          </View>
        )
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap", alignItems: "flex-end" }]}>
        <Field
          id="radio-host-voice-name"
          label={t("Another voice")}
          value={typed()}
          change={(v) => typed.set(v)}
          submit={() => {
            if (untracked(other)) p.choose(untracked(other));
          }}
        />
        {other() ? player(other, "radio-host-try-typed", other) : null}
        <Button
          id="radio-host-voice-use"
          label={t("Use this voice")}
          disabled={!other() || other() === p.value}
          press={() => p.choose(untracked(other))}
        />
      </View>
      <Text style={[type.meta, { fontSize: 12 }]}>
        {t("Enter its name or ID as the AI provider writes it.")}
      </Text>
      {trialWaits()
        ? (
          <Text accessibilityLiveRegion="polite" testID="radio-host-waits" style={type.meta}>
            {t("A new sample takes about 30 seconds to make. The server keeps it.")}
          </Text>
        )
        : null}
      {trialText()
        ? (
          <Text
            testID="radio-host-words"
            accessibilityLiveRegion="polite"
            style={[type.meta, { fontSize: 13, lineHeight: 19 }]}
          >
            {t("Radio host (AI voice): {text}", { text: trialText() })}
          </Text>
        )
        : null}
    </View>
  );
}
