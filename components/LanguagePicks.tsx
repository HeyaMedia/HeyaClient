// Two menus that choose the audio and subtitle language of a library or a series.
import { signal, Text, View } from "nsh";
import { describe, fixtures } from "../api/client";
import { languageRules, type RuleTarget, setLanguageRule } from "../api/languages";
import { fallbackLanguages, languageChoices, type Languages } from "../api/play";
import { Pick } from "../pages/admin/parts";
import { compact, ink, row, type } from "../theme";

const choices = signal<Languages>(fallbackLanguages);
let asked = false;
/** The languages the server knows. The usual ones show until it answers. */
export function useLanguageChoices() {
  if (!asked && !fixtures()) {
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
  const save = (change: { audio?: string | null; subtitles?: string | null }) => {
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
        ...list()[kind].map((l) => ({ id: l.code, label: l.label })),
      ]}
      choose={(code) => save({ [kind]: code === same ? null : code })}
    />
  );
  return (
    <View style={{ gap: 8, width: compact() || p.stacked ? "100%" : undefined }}>
      <View
        style={p.stacked
          ? { gap: 8, alignItems: "flex-start" }
          : [row, { gap: 8, flexWrap: "wrap" }]}
      >
        {pick("audio", "Audio")}
        {pick("subtitles", "Subtitles")}
      </View>
      {failed()
        ? <Text style={[type.meta, { color: ink.poor }]}>{"Not saved. " + failed()}</Text>
        : null}
    </View>
  );
}
