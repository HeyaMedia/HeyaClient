// Settings › AI › For me: the voice that speaks between songs.
import { View } from "nsh";
import { t } from "../../i18n";
import { type Language, languages } from "../../i18n/rules";
import { failure } from "../../api/client";
import {
  changeRadioHost,
  radioHost,
  type RadioHostChange,
  readRadioHost,
} from "../../api/radioHost";
import { notify } from "../../components/Toast";
import { Pick } from "../admin/parts";
import { Choice, Group, Row, SwitchChoice } from "./controls";

const often: [number, number][] = [[3, 5], [5, 8], [8, 12], [12, 20]];
const said = ([from, to]: [number, number]) => from + "–" + to;

export function RadioHostGroup() {
  void readRadioHost().catch(() => {});
  const change = (part: Partial<RadioHostChange>) =>
    void changeRadioHost(part).catch((e) => notify(failure(e).message, { tone: "poor" }));
  const now = () => radioHost()!;
  const span = () => said([now().songs_from, now().songs_to]);
  const names = () => [
    { id: "app", label: t("Same as Heya") },
    { id: "en", label: "English" },
    ...Object.entries(languages).map(([id, { name }]) => ({ id, label: name })),
  ];
  const chosen = () => now().language ?? "app";
  const voices = () =>
    now().voices.map((id) => ({ id, label: id[0]!.toUpperCase() + id.slice(1) }));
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
                "An AI voice says a few words about the songs. The AI provider gets the names of both songs with their artists, albums and years, and the description of the artist. How often you played a song goes only if AI may know your history. An hour of music costs a few cents.",
              )}
              checked={now().on}
              change={(on) => change({ on })}
            />
            {now().on
              ? (
                <View>
                  <Choice
                    id="radio-host-often"
                    name={t("Songs between two breaks")}
                    description={t(
                      "Heya picks a number in between, so it is never quite the same.",
                    )}
                    options={[
                      ...often.map(said),
                      ...often.some((one) => said(one) === span()) ? [] : [span()],
                    ]}
                    value={span()}
                    choose={(v) => {
                      const one = often.find((o) => said(o) === v);
                      if (one) change({ songs_from: one[0], songs_to: one[1] });
                    }}
                  />
                  <Row name={t("Voice")}>
                    <Pick
                      id="radio-host-voice"
                      label={t("Voice")}
                      value={voices().find((v) => v.id === now().voice)?.label ?? now().voice}
                      items={voices().map((v) => ({ ...v, checked: v.id === now().voice }))}
                      choose={(voice) => change({ voice })}
                    />
                  </Row>
                  <Row name={t("Language")}>
                    <Pick
                      id="radio-host-language"
                      label={t("Language")}
                      value={names().find((l) => l.id === chosen())?.label ?? chosen()}
                      items={names().map((l) => ({ ...l, checked: l.id === chosen() }))}
                      choose={(id) =>
                        change({ language: id === "app" ? null : id as Language | "en" })}
                    />
                  </Row>
                </View>
              )
              : null}
          </Group>
        )
        : null}
    </View>
  );
}
