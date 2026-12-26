// The audio and subtitle choices of a library, a series or a film.
import { signal, Text, View } from "nsh";
import { t } from "../i18n";
import { fromServer } from "../i18n/server";
import { describe } from "../api/client";
import { languageRules, type RuleTarget, setLanguageRule } from "../api/languages";
import { fallbackLanguages, languageChoices, type Languages } from "../api/play";
import { Pick } from "../pages/admin/parts";
import { compact, ink, row, type } from "../theme";

const choices = signal<Languages>(fallbackLanguages);
let asked = false;
/** The languages the server knows. The usual ones show until it answers. */
export function useLanguageChoices() {
  if (!asked) {
    asked = true;
    languageChoices().then((list) => choices.set(list)).catch(() => (asked = false));
  }
  return choices;
}

const same = "same";
export function LanguagePicks(p: { target: RuleTarget; wider: string; stacked?: boolean }) {
  const list = useLanguageChoices();
  const failed = signal("");
  const rule = () => languageRules()?.find((r) => r.id === p.target.id);
  const save = (change: Parameters<typeof setLanguageRule>[1]) => {
    failed.set("");
    setLanguageRule(p.target, change).catch((e) => failed.set(describe(e)));
  };
  const pick = (kind: "audio" | "subtitles", label: string) => (
    <Pick
      id={"language-" + kind + "-" + p.target.id}
      label={label}
      value={rule()?.[kind] ?? same}
      items={[
        { id: same, label: p.wider },
        ...list()[kind].map((l) => ({ id: l.code, label: fromServer(l.label) })),
      ]}
      choose={(code) =>
        save(
          code !== same
            ? { [kind]: code }
            : kind === "audio"
            ? { audio: null, commentary: null }
            : { subtitles: null, subtitles_foreign_only: null },
        )}
    />
  );
  // Off and forced already say when; a language can show always or only when needed.
  const language = () => !["off", "forced", undefined].includes(rule()?.subtitles ?? undefined);
  const when = () => {
    const only = rule()?.subtitles_foreign_only;
    return only == null ? same : only ? "foreign" : "always";
  };
  return (
    <View style={{ gap: 8, width: compact() || p.stacked ? "100%" : undefined }}>
      <View
        style={p.stacked
          ? { gap: 8, alignItems: "flex-start" }
          : [row, { gap: 8, flexWrap: "wrap" }]}
      >
        {pick("audio", t("Audio"))}
        {pick("subtitles", t("Subtitles"))}
        {language()
          ? (
            <Pick
              id={"language-when-" + p.target.id}
              label={t("Show subtitles")}
              value={when()}
              items={[
                { id: same, label: p.wider },
                { id: "always", label: t("Always") },
                { id: "foreign", label: t("Only when the audio is foreign") },
              ]}
              choose={(id) =>
                save({ subtitles_foreign_only: id === same ? null : id === "foreign" })}
            />
          )
          : null}
      </View>
      {failed()
        ? (
          <Text style={[type.meta, { color: ink.poor }]}>
            {t("Not saved. {failed}", { failed: failed() })}
          </Text>
        )
        : null}
    </View>
  );
}
