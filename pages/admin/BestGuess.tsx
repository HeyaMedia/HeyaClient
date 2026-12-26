// "Fix it as best you can": the server looks at everything that waits and says which
// match it would take, and why. A person reads that, starts it, and can take it all back.
import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { describe } from "../../api/client";
import type { Schema } from "../../api/client";
import { live } from "../../api/live";
import * as matching from "../../api/matching";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { ink, radius, row, type } from "../../theme";
import { count, named, plural } from "./format";
import { facts, Half } from "./matchParts";
import { Fold, Meter, narrow, outcome } from "./parts";

type Fix = Schema["MatchFix"];
type Reason = Schema["MatchFixPart"];

const rules: Record<string, string> = {
  songs: "Every file is a song of the suggested album, by title and length",
  length: "The song has the same length",
  most_songs: "More than half of the files are songs of the suggested album",
  song_count: "The suggested album has as many songs",
  edition: "Keeps the match it has. Only the song lengths are unusual",
  only: "The only suggestion, and what is known agrees",
};
const reasons: Record<string, string> = {
  no_candidates: "Nothing was found",
  several_candidates: "Several suggestions fit equally well",
  same_name: "Several have the same name",
  kind_mismatch: "The suggestion is something else, such as a single for an album",
  title_differs: "The title differs",
  artist_differs: "The artist differs",
  year_differs: "The year differs",
  songs_differ: "The songs differ",
  length_differs: "The length differs",
  namesake: "It belongs to another artist with the same name",
  changed: "It changed while Heya looked",
  unread: "The details could not be read",
};
const kinds: Record<string, [string, string]> = {
  album: ["album", "albums"],
  track: ["song", "songs"],
  artist: ["artist", "artists"],
  movie: ["movie", "movies"],
  series: ["series", "series"],
  book: ["book", "books"],
  audiobook: ["audiobook", "audiobooks"],
};
const things = (n: number, kind: string) => plural(n, ...(kinds[kind] ?? ["item", "items"]));
const moving = (fix?: Fix | null) =>
  !!fix && !fix.paused && ["looking", "fixing"].includes(fix.state);

export function BestGuess(p: {
  library: string;
  /** Whether this server can do it. */
  offered: (can: boolean) => void;
  /** The matches changed. */
  changed: () => void;
}) {
  const reading = signal<Fix | null | undefined>(undefined);
  const state = live(
    async () => {
      const { fix } = await matching.fix(p.library);
      reading.set(fix ?? null);
      return fix ?? null;
    },
    () => moving(reading()) ? 2000 : 0,
  );
  const fix = computed(() => state.data() ?? undefined);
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
  const steer = (action: "pause" | "resume" | "cancel") => () => {
    const run = untracked(fix)?.run;
    if (run) void act(() => matching.steerFix(p.library, run, action));
  };
  const start = () => {
    const run = untracked(fix)?.run;
    open.set(false);
    if (run) void act(() => matching.applyFixes(p.library, run));
  };
  const undo = () => {
    const run = untracked(fix)?.run;
    if (!run) return;
    void act(async () => {
      const { restored, kept } = await matching.undo(p.library, run);
      result.say(facts([
        plural(restored.length, "item waits", "items wait") + " again.",
        kept.length && plural(kept.length, "item") + " changed since then and stayed.",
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
          now.paused ? "Paused" : "Looking at everything that waits",
          "Looked at " + count(now.examined) + " of " + count(now.total) +
          ". Nothing changes yet.",
        ];
      case "found":
        return now.fixable
          ? [
            "Heya can fix " + count(now.fixable) + " of " + count(now.total),
            "Look at what it would do. Nothing has changed yet.",
          ]
          : ["Heya can't fix any of these safely", "They need a look by you."];
      case "fixing":
        return [
          now.paused ? "Paused" : "Fixing",
          "Fixed " + count(now.fixed) + " of " + count(now.fixable) + ".",
        ];
      case "done":
        if (now.fixed && now.undone >= now.fixed) break;
        return [
          "Fixed " + count(now.fixed),
          now.undone
            ? count(now.undone) + " of them were taken back."
            : "The rest needs a look by you.",
        ];
      case "cancelled":
        if (undoable()) return ["Stopped", "Fixed " + count(now.fixed) + " before that."];
    }
    return [
      "Let Heya fix what it can",
      "It compares titles, artists, years and song lengths, and shows you the result first.",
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
              borderRadius: radius.card,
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
                      label={fix()!.paused ? "Go on" : "Pause"}
                      disabled={busy()}
                      press={() => steer(untracked(fix)!.paused ? "resume" : "pause")()}
                    />
                    <Button
                      small
                      quiet
                      id="guess-stop"
                      label="Stop"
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
                          label={fix()!.fixable ? "See what it would do" : "See why"}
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
                          label="Details"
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
                          label={"Undo " + count(fix()!.fixed - fix()!.undone)}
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
                        ? "Look again"
                        : "Fix it as best you can"}
                      disabled={busy()}
                      press={look}
                    />
                  </View>
                )}
            </View>
            {phase() === "looking"
              ? <Meter label="Looked at" fraction={fix()!.examined / (fix()!.total || 1)} />
              : null}
            {phase() === "fixing"
              ? <Meter label="Fixed" fraction={fix()!.fixed / (fix()!.fixable || 1)} />
              : null}
            {result.view("guess-result")}
          </View>
        )
        : null}
      {open() && fix() ? <Plan fix={fix()!} start={start} close={() => open.set(false)} /> : null}
    </>
  );
}

/** What a run would do, with examples, before it does it. */
function Plan(p: { fix: Fix; start: () => void; close: () => void }) {
  const found = () => p.fix.state === "found";
  const left = () => p.fix.left.reduce((sum, part) => sum + part.count, 0);
  return (
    <Modal
      label="What Heya would fix"
      title={found()
        ? "Heya can fix " + count(p.fix.fixable) + " of " + count(p.fix.total)
        : "Fixed " + count(p.fix.fixed)}
      eyebrow="Your files → the match"
      closeId="plan-close"
      close={p.close}
      width={860}
      height="86%"
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 22 }}>
        {p.fix.rules.length
          ? (
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.mono}>{found() ? "WOULD BE FIXED" : "FIXED"}</Text>
              <Each of={p.fix.rules} key={(part) => part.kind + part.code}>
                {(part, i) => (
                  <Group
                    part={part()}
                    text={rules[part().code] ?? named(part().code)}
                    open={!i()}
                  />
                )}
              </Each>
            </View>
          )
          : null}
        {left()
          ? (
            <View style={{ gap: 6 }}>
              <Text role="header" style={type.mono}>{"LEFT FOR YOU  " + count(left())}</Text>
              <Each of={p.fix.left} key={(part) => part.kind + part.code}>
                {(part) => (
                  <Group
                    part={part()}
                    text={reasons[part().code] ?? named(part().code)}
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
              Some of these can be wrong. Undo takes all of them back for 30 days. No file is
              changed or deleted, and what you decided yourself stays.
            </Text>
          )
          : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button quiet id="plan-cancel" label="Close" press={p.close} />
          {found() && p.fix.fixable
            ? (
              <Button
                primary
                id="plan-start"
                icon="check"
                label={"Fix " + count(p.fix.fixable)}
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
          {p.text + (p.part.count > p.part.examples.length ? ". For example:" : ".")}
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
                  x().result === "changed" && "Changed since then",
                  x().result === "failed" && "Did not work",
                ])}
              />
            </View>
          )}
        </Each>
      </View>
    </Fold>
  );
}
