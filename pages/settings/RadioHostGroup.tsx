// Settings › AI › For me: the voice that speaks between songs.
import { View } from "nsh";
import { later, said, sentences, shownLanguage, t } from "../../i18n";
import { type Language, languages } from "../../i18n/rules";
import { failure } from "../../api/client";
import {
  changeRadioHost,
  radioHost,
  type RadioHostChange,
  readRadioHost,
  voicesOf,
} from "../../api/radioHost";
import { notify } from "../../components/Toast";
import { Notice, Pick } from "../admin/parts";
import { voiceName, VoicePicker } from "./VoicePicker";
import { WeatherTown } from "./WeatherTown";
import { Choice, divided, Group, Label, Row, SwitchChoice } from "./controls";

const often: [number, number][] = [[3, 5], [5, 8], [8, 12], [12, 20]];
const range = ([from, to]: [number, number]) => from + "–" + to;

/** The characters by the code of the server. */
const characters: Record<string, string> = {
  easy_going: later("Easy-going"),
  cheeky: later("Cheeky"),
  late_night: later("Late night", "a calm radio host"),
  big_energy: later("Big energy"),
  just_the_facts: later("Just the facts"),
};
const characterName = (code: string) => characters[code] ?? code;
/** The name of a character in the language of the app. */
export const characterTitle = (code: string) => said(characterName(code));

export function RadioHostGroup() {
  void readRadioHost().catch(() => {});
  const change = (part: Partial<RadioHostChange>) =>
    void changeRadioHost(part).catch((e) => notify(failure(e).message, { tone: "poor" }));
  const now = () => radioHost()!;
  const span = () => range([now().songs_from, now().songs_to]);
  const names = () => [
    { id: "app", label: t("Same as Heya") },
    { id: "en", label: "English" },
    ...Object.entries(languages).map(([id, { name }]) => ({ id, label: name })),
  ];
  const chosen = () => now().language ?? "app";
  /** Why another voice speaks than the chosen one. */
  const problem = () => {
    const wrong = now().voice_problem;
    if (!wrong) return "";
    const list = voicesOf(now());
    const names = { voice: voiceName(wrong.voice, list), other: voiceName(now().voice, list) };
    return wrong.reason === "refused"
      ? sentences(
        t("The AI provider refused {voice}.", names),
        wrong.message ? t("The provider said: {message}", { message: wrong.message }) : "",
        t("{other} speaks instead.", names),
      )
      : t("The chosen model does not have {voice}. {other} speaks instead.", names);
  };
  // A plain view around the condition, which would build a fragment anew after each answer.
  return (
    <View>
      {radioHost()
        ? (
          <Group title={t("Radio host")}>
            <SwitchChoice
              id="radio-host"
              name={t("A host speaks between songs")}
              description={t(
                "An AI voice talks over the beginning of a song. The AI provider gets the names of both songs, what Heya knows about them and their artists, and the date and time. How often you played a song goes only if AI may know your history. An hour of music costs less than 10 cents.",
              )}
              checked={now().on}
              change={(on) => change({ on })}
            />
            {now().on
              ? (
                <Choice
                  id="radio-host-often"
                  name={t("Songs between two breaks")}
                  description={t(
                    "Heya picks a number in between, so it is never quite the same.",
                  )}
                  options={[
                    ...often.map(range),
                    ...often.some((one) => range(one) === span()) ? [] : [span()],
                  ]}
                  value={span()}
                  choose={(v) => {
                    const one = often.find((o) => range(o) === v);
                    if (one) change({ songs_from: one[0], songs_to: one[1] });
                  }}
                />
              )
              : null}
            {now().characters?.length
              ? (
                <Choice
                  id="radio-host-character"
                  name={t("Character")}
                  description={t("How the host talks. Play a voice below to hear it.")}
                  options={now().characters.map(characterName)}
                  value={characterName(now().character)}
                  choose={(name) => {
                    const character = now().characters.find((code) => characterName(code) === name);
                    if (character) change({ character });
                  }}
                />
              )
              : null}
            <View style={[divided, { paddingHorizontal: 18, paddingVertical: 16, gap: 12 }]}>
              <Label
                name={t("Voice")}
                description={t(
                  "Press play to hear a voice in the chosen language, as loud as between your songs. The first time costs up to 3 cents. The server keeps the sound for everybody.",
                )}
              />
              {problem() ? <Notice id="radio-host-problem" tone="fair" text={problem()} /> : null}
              <VoicePicker
                list={voicesOf(now())}
                value={now().voice_fits ? null : now().voice_chosen ?? now().voice}
                suggestion={now().voice_suggested
                  ? { label: t("Fits the character"), voice: now().voice_suggested! }
                  : undefined}
                choose={(voice) => change({ voice })}
                language={now().language ?? shownLanguage()}
                character={now().character}
              />
            </View>
            <Row name={t("Language")}>
              <Pick
                id="radio-host-language"
                label={t("Language")}
                value={names().find((l) => l.id === chosen())?.label ??
                  chosen()}
                items={names().map((l) => ({
                  ...l,
                  checked: l.id === chosen(),
                }))}
                choose={(id) =>
                  change({
                    language: id === "app" ? null : id as Language | "en",
                  })}
              />
            </Row>
            {now().characters?.length
              ? <WeatherTown place={now().place ?? null} choose={(place) => change({ place })} />
              : null}
          </Group>
        )
        : null}
    </View>
  );
}
