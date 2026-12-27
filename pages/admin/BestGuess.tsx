// "Fix it as best you can": the server looks at everything that waits and says which
// match it would take, and why. A person reads that, starts it, and can take it all back.
import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, t } from "../../i18n";
import { describe } from "../../api/client";
import type { Schema } from "../../api/client";
import { live } from "../../api/live";
import * as matching from "../../api/matching";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { ink, rounding, row, type } from "../../theme";
import { count, named } from "./format";
import { facts, Half, things } from "./matchParts";
import { Fold, Meter, narrow, outcome } from "./parts";
import { ruled, Suggested, suggested, sure, type Taken, useAsking } from "./Suggested";

type Fix = Schema["MatchFix"];
type Reason = Schema["MatchFixPart"];

const rules: Record<string, string> = {
  songs: later("Every file is a song of the suggested album, by title and length"),
  length: later("The song has the same length"),
  most_songs: later("More than half of the files are songs of the suggested album"),
  song_count: later("The suggested album has as many songs"),
  edition: later("Keeps the match it has. Only the song lengths are unusual"),
  only: later("The only suggestion, and what is known agrees"),
};
const reasons: Record<string, string> = {
  no_candidates: later("Nothing was found"),
  several_candidates: later("Several suggestions fit equally well"),
  same_name: later("Several have the same name"),
  kind_mismatch: later("The suggestion is something else, such as a single for an album"),
  title_differs: later("The title differs"),
  artist_differs: later("The artist differs"),
  year_differs: later("The year differs"),
  songs_differ: later("The songs differ"),
  length_differs: later("The length differs"),
  namesake: later("It belongs to another artist with the same name"),
  changed: later("It changed while Heya looked"),
  unread: later("The details could not be read"),
};
const moving = (fix?: Fix | null) =>
  !!fix && (fix.asking || !fix.paused && ["looking", "fixing"].includes(fix.state));

export function BestGuess(p: {
  library: string;
  /** Whether this server can do it. */
  offered: (can: boolean) => void;
  /** The matches changed. */
  changed: () => void;
}) {
  const state = live(() => matching.fix(p.library), (): number => moving(fix()) ? 2000 : 0);
  const fix = computed(() => state.data()?.fix ?? undefined);
  const phase = computed(() => fix()?.state);
  const offered = computed(() => state.data() !== undefined);
  effect(() => p.offered(offered()));
  const busy = signal(false);
  const open = signal(false);
  const result = outcome();
  let before: string | undefined;
  effect(() => {
    const now = phase();
    if (before === "fixing" && now && now !== "fixing") untracked(() => p.changed());
    before = now;
  });

  async function act(run: () => Promise<unknown>) {
    if (untracked(busy)) return;
    busy.set(true);
    result.clear();
    try {
      await run();
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      await state.refresh();
      busy.set(false);
    }
  }
  const look = () => void act(() => matching.lookForFixes(p.library));
  const steer = (action: Schema["MatchFixAction"]) => () => {
    const run = untracked(fix)?.run;
    if (run) void act(() => matching.steerFix(p.library, run, action));
  };
  const start = () => {
    const run = untracked(fix)?.run;
    open.set(false);
    if (run) void act(() => matching.applyFixes(p.library, run));
  };
  /** Takes suggestions of the AI. The list stays open for the next ones. */
  const take = (what: Taken) => {
    const run = untracked(fix)?.run;
    if (run) void act(() => matching.applyFixes(p.library, run, what));
  };
  const asks = useAsking();
  /** The rules leave titles that the AI can look at. */
  const more = computed(() => !!fix() && fix()!.to_ask > 0 && asks());
  const undo = () => {
    const run = untracked(fix)?.run;
    if (!run) return;
    void act(async () => {
      const { restored, kept } = await matching.undo(p.library, run);
      result.say(facts([
        plural(restored.length, "{n} item waits again.", "{n} items wait again."),
        kept.length &&
        plural(
          kept.length,
          "{n} item changed since then and stayed.",
          "{n} items changed since then and stayed.",
        ),
      ]));
      p.changed();
    });
  };
  /** Undo works for 30 days. */
  const undoable = () => {
    const now = fix();
    const end = Date.parse(now?.finished_at ?? now?.created_at ?? "");
    return !!now && now.fixed > now.undone && Date.now() - end < 30 * 86_400_000;
  };
  const words = (): [string, string] => {
    const now = fix();
    switch (now?.state) {
      case "looking":
        return [
          now.paused ? t("Paused") : t("Looking at everything that waits"),
          t("Looked at {examined} of {total}. Nothing changes yet.", {
            examined: count(now.examined),
            total: count(now.total),
          }),
        ];
      case "found":
        if (now.asking) {
          return [
            t("The AI looks at the rest"),
            t("Asked about {asked} of {total}. Nothing changes yet.", {
              asked: count(now.asked),
              total: count(now.asked + now.to_ask),
            }),
          ];
        }
        if (suggested(now) && !sure(now)) {
          return [
            plural(
              suggested(now),
              "{n} suggestion of the AI waits for you",
              "{n} suggestions of the AI wait for you",
            ),
            t("Look at each one, and take what is right."),
          ];
        }
        return sure(now)
          ? [
            t("Heya can fix {fixable} of {total}", {
              fixable: count(sure(now)),
              total: count(now.total),
            }),
            t("Look at what it would do. Nothing has changed yet."),
          ]
          : [t("Heya can't fix any of these safely"), t("They need a look by you.")];
      case "fixing":
        return [
          now.paused ? t("Paused") : t("Fixing"),
          // With suggestions of the AI, only some of them were chosen.
          ruled(now).length === now.rules.length
            ? t("Fixed {fixed} of {fixable}.", {
              fixed: count(now.fixed),
              fixable: count(now.fixable),
            })
            : t("Fixed {fixed}", { fixed: count(now.fixed) }),
        ];
      case "done":
        if (now.fixed && now.undone >= now.fixed) break;
        return [
          t("Fixed {fixed}", { fixed: count(now.fixed) }),
          now.undone
            ? t("{undone} of them were taken back.", { undone: count(now.undone) })
            : t("The rest needs a look by you."),
        ];
      case "cancelled":
        if (undoable()) {
          return [
            t("Stopped"),
            plural(now.fixed, "Fixed {n} before that.", "Fixed {n} before that."),
          ];
        }
    }
    return [
      t("Let Heya fix what it can"),
      t("It compares titles, artists, years and song lengths, and shows you the result first."),
    ];
  };
  return (
    <>
      {offered()
        ? (
          <View
            testID={"guess-" + p.library}
            style={{
              gap: 14,
              padding: 18,
              ...rounding.card,
              borderWidth: 1,
              borderColor: ink.rule,
              backgroundColor: ink.raised,
            }}
          >
            <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
              <View style={{ flex: 1, minWidth: 240, gap: 4 }}>
                <Text style={[type.title, { fontSize: 17 }]}>{words()[0]}</Text>
                <Text style={type.meta}>{words()[1]}</Text>
              </View>
              {phase() === "looking" || phase() === "fixing"
                ? (
                  <View style={[row, { gap: 8 }]}>
                    <Button
                      small
                      id="guess-pause"
                      label={fix()!.paused ? t("Go on") : t("Pause")}
                      disabled={busy()}
                      press={() => steer(untracked(fix)!.paused ? "resume" : "pause")()}
                    />
                    <Button
                      small
                      quiet
                      id="guess-stop"
                      label={t("Stop")}
                      disabled={busy()}
                      press={steer("cancel")}
                    />
                  </View>
                )
                : (
                  <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                    {phase() === "found"
                      ? (
                        <Button
                          primary
                          small
                          id="guess-open"
                          label={sure(fix()!)
                            ? t("See what it would do")
                            : suggested(fix()!)
                            ? t("See the suggestions")
                            : more()
                            ? t("See what is left")
                            : t("See why")}
                          press={() => open.set(true)}
                        />
                      )
                      : null}
                    {phase() === "done"
                      ? (
                        <Button
                          small
                          quiet
                          id="guess-open"
                          label={t("Details")}
                          press={() => open.set(true)}
                        />
                      )
                      : null}
                    {undoable()
                      ? (
                        <Button
                          small
                          id="guess-undo"
                          icon="restart"
                          label={t("Undo {fixed}", { fixed: count(fix()!.fixed - fix()!.undone) })}
                          disabled={busy()}
                          press={undo}
                        />
                      )
                      : null}
                    <Button
                      small
                      primary={!phase() || phase() === "cancelled"}
                      quiet={phase() === "found" || phase() === "done"}
                      id="guess-look"
                      label={phase() === "found" || phase() === "done"
                        ? t("Look again")
                        : t("Fix it as best you can")}
                      disabled={busy()}
                      press={look}
                    />
                  </View>
                )}
            </View>
            {phase() === "looking"
              ? <Meter label={t("Looked at")} fraction={fix()!.examined / (fix()!.total || 1)} />
              : null}
            {phase() === "fixing"
              ? (
                <Meter
                  label={t("Fixed")}
                  fraction={ruled(fix()!).length === fix()!.rules.length
                    ? fix()!.fixed / (fix()!.fixable || 1)
                    : undefined}
                />
              )
              : null}
            {result.view("guess-result")}
          </View>
        )
        : null}
      {open() && fix()
        ? (
          <Plan
            fix={fix()!}
            busy={busy()}
            start={start}
            ask={steer("ask")}
            stop={steer("stop_asking")}
            take={take}
            close={() => open.set(false)}
          />
        )
        : null}
    </>
  );
}

/** What a run would do, with examples, before it does it. */
function Plan(p: {
  fix: Fix;
  busy: boolean;
  start: () => void;
  ask: () => void;
  stop: () => void;
  take: (what: Taken) => void;
  close: () => void;
}) {
  const mine = computed(() => ruled(p.fix));
  const now = computed(() => sure(p.fix));
  const found = () => p.fix.state === "found";
  const left = () => p.fix.left.reduce((sum, part) => sum + part.count, 0);
  return (
    <Modal
      label={t("What Heya would fix")}
      title={found() && now()
        ? t("Heya can fix {fixable} of {total}", {
          fixable: count(now()),
          total: count(p.fix.total),
        })
        : found() && !p.fix.fixed
        ? t("Heya can't fix any of these safely")
        : t("Fixed {fixed}", { fixed: count(p.fix.fixed) })}
      eyebrow={t("Your files → the match")}
      closeId="plan-close"
      close={p.close}
      width={860}
      height="86%"
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 22 }}>
        {mine().length
          ? (
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.mono}>
                {found() && now() ? capitals(t("Would be fixed")) : capitals(t("Fixed"))}
              </Text>
              <Each of={mine()} key={(part) => part.kind + part.code}>
                {(part, i) => (
                  <Group
                    part={part()}
                    text={said(rules[part().code]) ?? named(part().code)}
                    open={!i()}
                  />
                )}
              </Each>
            </View>
          )
          : null}
        <Suggested
          fix={p.fix}
          busy={p.busy}
          ask={p.ask}
          stop={p.stop}
          take={p.take}
        />
        {left()
          ? (
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.mono}>
                {capitals(t("Left for you")) + "  " + count(left())}
              </Text>
              <Each of={p.fix.left} key={(part) => part.kind + part.code}>
                {(part) => (
                  <Group
                    part={part()}
                    text={said(reasons[part().code]) ?? named(part().code)}
                  />
                )}
              </Each>
            </View>
          )
          : null}
      </Scroll>
      <View style={{ gap: 12, padding: 20, borderTopWidth: 1, borderColor: ink.rule }}>
        {found()
          ? (
            <Text style={type.meta}>
              {t(
                "Some of these can be wrong. Undo takes all of them back for 30 days. No file is changed or deleted, and what you decided yourself stays.",
              )}
            </Text>
          )
          : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button quiet id="plan-cancel" label={t("Close")} press={p.close} />
          {found() && now()
            ? (
              <Button
                primary
                id="plan-start"
                icon="check"
                label={t("Fix {fixable}", { fixable: count(now()) })}
                press={p.start}
              />
            )
            : null}
        </View>
      </View>
    </Modal>
  );
}

function Group(p: { part: Reason; text: string; open?: boolean }) {
  return (
    <Fold
      id={"plan-" + p.part.kind + "-" + p.part.code}
      title={things(p.part.count, p.part.kind)}
      about={p.text}
      open={p.open}
    >
      <View style={{ gap: 10, paddingLeft: 34, paddingBottom: 8 }}>
        <Text style={type.meta}>
          {p.text + (p.part.count > p.part.examples.length ? t(". For example:") : ".")}
        </Text>
        <Each of={p.part.examples} key={(x) => x.id}>
          {(x) => (
            <View
              style={{ flexDirection: narrow() ? "column" : "row", gap: narrow() ? 2 : 14 }}
            >
              <Half title={x().title} note={facts([x().artist, x().year])} />
              <Half
                title={x().record_title ?? "—"}
                note={facts([
                  x().record_artist,
                  x().record_year,
                  x().result === "changed" && t("Changed since then"),
                  x().result === "failed" && t("Did not work"),
                ])}
              />
            </View>
          )}
        </Each>
      </View>
    </Fold>
  );
}
