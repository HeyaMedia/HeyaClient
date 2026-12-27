// What the AI provider suggests for titles that the rules of a run leave. An
// administrator asks for it, reads why, and takes each match or not.
import { computed, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { aiSettings } from "../../api/ai";
import { aiTrouble } from "../../api/aiTrouble";
import type { Schema } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { ink, rounding, row, type } from "../../theme";
import { count } from "./format";
import { facts, Half, things } from "./matchParts";
import { Fold, Meter, narrow, Notice } from "./parts";

type Fix = Schema["MatchFix"];
type Part = Schema["MatchFixPart"];
/** What to take: whole groups by their code, or single titles. */
export type Taken = { rules: string[] } | { items: string[] };

const codes = ["model", "model_likely"] as const;
const byModel = (part: Part) => part.code.startsWith("model");
/** What waits in a group. The examples say which ones a person already took. */
const waiting = (part: Part) =>
  Math.max(0, part.count - part.examples.filter((one) => one.result).length);
const sum = (parts: Part[], of: (part: Part) => number) =>
  parts.reduce((all, part) => all + of(part), 0);

/** The groups of the rules alone. */
export const ruled = (fix: Fix) => fix.rules.filter((part) => !byModel(part));
/** How many titles the rules can still fix. They are all taken at once. */
export const sure = (fix: Fix) =>
  sum(ruled(fix), (part) => part.examples.some((one) => one.result) ? 0 : part.count);
/** How many suggestions of the AI wait for a yes. */
export const suggested = (fix: Fix) => sum(fix.rules.filter(byModel), waiting);

const quiet = () => 0;
/** Whether the AI provider can look at a run now. An older server says nothing of it. */
export function useAsking() {
  const ai = live(aiSettings, quiet);
  return computed(() =>
    ai.data()?.state === "ready" && !!ai.data()!.tasks.find((task) => task.name === "tidy")?.on
  );
}

export function Suggested(p: {
  fix: Fix;
  busy: boolean;
  ask: () => void;
  stop: () => void;
  take: (what: Taken) => void;
}) {
  const ready = useAsking();
  const can = computed(() => p.fix.state === "found");
  const offers = computed(() => can() && !p.fix.asking && p.fix.to_ask > 0 && ready());
  const asking = computed(() => can() && p.fix.asking);
  const trouble = computed(() => p.fix.asking ? "" : p.fix.ai_trouble ?? "");
  const some = computed(() => p.fix.rules.some(byModel));
  const shown = computed(() => offers() || asking() || some() || !!trouble());
  return (
    <View>
      {shown()
        ? (
          <View testID="suggested" style={{ gap: 14 }}>
            <Text role="header" style={type.mono}>{capitals(t("Suggested by AI"))}</Text>
            <Text style={type.meta}>
              {t(
                "The AI provider only suggests matches, and you decide. No file is renamed. It gets titles, artists, years, song lengths and the name of a file, but never its folders.",
              )}
            </Text>
            {asking()
              ? (
                <View style={{ gap: 10 }}>
                  <View style={[row, { gap: 14 }]}>
                    <Text style={[type.label, { flex: 1 }]}>
                      {t("Asked about {asked} of {total}", {
                        asked: count(p.fix.asked),
                        total: count(p.fix.asked + p.fix.to_ask),
                      })}
                    </Text>
                    <Button
                      small
                      quiet
                      id="suggest-stop"
                      label={t("Stop")}
                      disabled={p.busy}
                      press={p.stop}
                    />
                  </View>
                  <Meter
                    label={t("Asked")}
                    fraction={p.fix.asked / (p.fix.asked + p.fix.to_ask || 1)}
                  />
                </View>
              )
              : null}
            {trouble()
              ? <Notice id="suggest-trouble" tone="fair" text={aiTrouble(trouble())} />
              : null}
            {offers()
              ? (
                <View style={row}>
                  <Button
                    small
                    id="suggest-ask"
                    icon="search"
                    label={plural(
                      p.fix.to_ask,
                      "Ask the AI about {n} title",
                      "Ask the AI about {n} titles",
                    )}
                    disabled={p.busy}
                    press={p.ask}
                  />
                </View>
              )
              : null}
            <Each of={codes}>
              {(code) => (
                <Group
                  code={code()}
                  parts={p.fix.rules.filter((part) => part.code === code())}
                  can={can() && !p.busy}
                  take={p.take}
                />
              )}
            </Each>
          </View>
        )
        : null}
    </View>
  );
}

/** One group: what the AI is sure of, or what it finds likely. */
function Group(p: {
  code: (typeof codes)[number];
  parts: Part[];
  can: boolean;
  take: (what: Taken) => void;
}) {
  const left = computed(() => sum(p.parts, waiting));
  const some = computed(() => p.parts.length > 0);
  const name = () => p.code === "model" ? t("The AI is sure") : t("The AI finds it likely");
  return (
    <View>
      {some()
        ? (
          <View style={{ gap: 6 }}>
            <View style={[row, { gap: 14, minHeight: 34 }]}>
              <Text style={[type.label, { flex: 1 }]}>{name()}</Text>
              {left()
                ? (
                  <Button
                    small
                    id={"suggest-take-" + p.code}
                    label={plural(left(), "Take {n} match", "Take {n} matches")}
                    disabled={!p.can}
                    press={() => p.take({ rules: [untracked(() => p.code)] })}
                  />
                )
                : null}
            </View>
            <Each of={p.parts} key={(part) => part.kind}>
              {(part) => (
                <Fold
                  id={"suggest-" + p.code + "-" + part().kind}
                  title={things(part().count, part().kind)}
                  about={t("Each one says why")}
                  open={p.code === "model"}
                >
                  <View style={{ gap: 10 }}>
                    <Each of={part().examples} key={(one) => one.id}>
                      {(one) => <Suggestion one={one()} can={p.can} take={p.take} />}
                    </Each>
                    {part().count > part().examples.length
                      ? (
                        <Text style={type.meta}>
                          {t("Heya shows the first {n}.", { n: count(part().examples.length) })}
                        </Text>
                      )
                      : null}
                  </View>
                </Fold>
              )}
            </Each>
          </View>
        )
        : null}
    </View>
  );
}

function Suggestion(
  p: { one: Schema["MatchFixExample"]; can: boolean; take: (what: Taken) => void },
) {
  const result = () =>
    p.one.result === "fixed"
      ? t("Taken")
      : p.one.result === "changed"
      ? t("Changed since then")
      : p.one.result
      ? t("Did not work")
      : "";
  return (
    <View
      testID={"suggestion-" + p.one.id}
      style={{
        gap: 10,
        padding: 14,
        ...rounding.button,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={{ flexDirection: narrow() ? "column" : "row", gap: narrow() ? 6 : 14 }}>
        <Half title={p.one.title} note={facts([p.one.artist, p.one.year])} />
        <Half
          title={p.one.record_title ?? "—"}
          note={facts([p.one.record_artist, p.one.record_year])}
        />
        {result() ? <Text style={type.meta}>{result()}</Text> : (
          <Button
            small
            quiet
            id={"suggest-one-" + p.one.id}
            label={t("Take this")}
            about={p.one.title}
            disabled={!p.can}
            press={() => p.take({ items: [untracked(() => p.one.id)] })}
          />
        )}
      </View>
      {p.one.why ? <Text style={type.meta}>{p.one.why}</Text> : null}
    </View>
  );
}
