// Seasons whose files seem to sit on the wrong episodes. One decision covers a
// season: move the ticked files, or say that the numbers are right.
import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import * as matching from "../../api/matching";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { playFile } from "../../store";
import { ink, radius, row, type } from "../../theme";
import { plural } from "./format";
import { confirmation, More, narrow, Notice, outcome, Part, Pending } from "./parts";

type Slot = Pick<matching.NumberedEpisode, "season" | "number">;
const card = {
  borderRadius: radius.card,
  borderWidth: 1,
  borderColor: ink.rule,
  backgroundColor: ink.surface,
  overflow: "hidden" as const,
};
const code = (e: Slot) => "S" + e.season + " E" + (e.number ?? "?");
const minutes = (ms?: number | null) => ms ? Math.round(ms / 60_000) + " min" : "";
/** The library must list the episode under the number that is sent. */
const movable = (f: matching.NumberedFile) =>
  f.disagrees && f.proposed.length > 0 &&
  f.proposed.every((e) => e.number != null && !e.numbering && e.season === f.proposed[0]!.season);

/** What the file says about itself. */
const clues = (f: matching.NumberedFile) =>
  [
    f.video_title && "Title in the video: " + f.video_title,
    f.nfo_title && "Title in the info file: " + f.nfo_title,
  ].filter(Boolean).join("\n");
/** How many files of a season have which clue. */
const strength = (s: matching.SeasonIssue) =>
  [
    s.both_files && s.both_files + " with two clues",
    s.video_title_files && s.video_title_files + " by the title in the video",
    s.id_files && s.id_files + " by the ID only",
  ].filter(Boolean).join("  ·  ");

function EpisodeSide(p: { title: string; list: matching.NumberedEpisode[]; tone: string }) {
  return (
    <View style={{ flex: 1, minWidth: 200, gap: 8 }}>
      <Text style={[type.mono, { fontSize: 10, color: p.tone }]}>{p.title.toUpperCase()}</Text>
      <Each of={p.list} key={(e, i) => (e.id ?? "") + code(e) + i}>
        {(e) => (
          <View style={[row, { gap: 10, alignItems: "flex-start" }]}>
            <View style={{ width: 96, height: 54 }}>
              <ArtView src={e().still ?? undefined} radius={5} fallbackIcon="movie" />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={[type.label, { numberOfLines: 2 }]}>{e().title || "No title"}</Text>
              <Text style={[type.meta, { fontSize: 12 }]}>
                {[code(e()), minutes(e().duration_ms)].filter(Boolean).join("  ·  ")}
              </Text>
            </View>
          </View>
        )}
      </Each>
      {p.list.length ? null : <Text style={type.meta}>Not known</Text>}
    </View>
  );
}

/** The comparison to open again after the player closes. */
let resume: { item: matching.SeasonIssue; taps: Record<string, boolean> } | undefined;

function SeasonFiles(p: {
  taps?: Record<string, boolean>;
  item: matching.SeasonIssue;
  close: () => void;
  done: (text: string) => void;
}) {
  const id = untracked(() => p.item.season_id);
  const state = live(() => matching.numbering(id));
  // Only files with two clues start out ticked. A tap changes that.
  const taps = signal<Record<string, boolean>>(untracked(() => p.taps) ?? {});
  const ticked = (f: matching.NumberedFile) =>
    movable(f) && (taps()[f.file_id] ?? f.evidence === "both");
  const everything = signal(false);
  const busy = signal("");
  const error = signal("");
  const confirm = confirmation();
  // The titles of the other episodes arrive a little later.
  let asks = 0;
  effect(() => {
    if (!state.data()?.pending || asks++ >= 6) return;
    const timer = setTimeout(() => void state.refresh(), 2500);
    return () => clearTimeout(timer);
  });
  const files = computed(() => state.data()?.files ?? []);
  const shown = computed(() => everything() ? files() : files().filter((f) => f.disagrees));
  const chosen = computed(() => files().filter(ticked));
  const staying = computed(() => {
    const gone = new Set(chosen().map((f) => f.file_id));
    return new Set(
      files().filter((f) => !gone.has(f.file_id)).flatMap((f) => f.current.map(code)),
    );
  });
  const shares = (f: matching.NumberedFile) =>
    ticked(f) && f.proposed.some((e) => staying().has(code(e)));
  function toggle(f: matching.NumberedFile) {
    const on = untracked(() => ticked(f));
    taps.set({ ...untracked(taps), [f.file_id]: !on });
  }
  async function act(name: string, work: () => Promise<void>) {
    if (untracked(busy)) return;
    busy.set(name);
    error.set("");
    try {
      await work();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set("");
    }
  }
  const move = () =>
    act("move", async () => {
      const body = untracked(chosen).map((f) => ({
        file_id: f.file_id,
        season: f.proposed[0]!.season,
        episodes: f.proposed.map((e) => e.number!),
      }));
      const plan = await matching.moveFiles(id, body, true);
      const c = plan.carried;
      const along = [
        c.progress &&
        plural(c.progress, "watched state or position", "watched states and positions"),
        c.plays && plural(c.plays, "play"),
        c.list_items && plural(c.list_items, "playlist entry", "playlist entries"),
        c.edits && plural(c.edits, "episode with your edits", "episodes with your edits"),
      ].filter(Boolean);
      confirm.ask({
        title: "Move " + plural(plan.files.length, "file") + "?",
        text: (along.length ? "These move along: " + along.join(", ") + ". " : "") +
          "The files on disk stay as they are. You can undo this.",
        action: "Move",
        run: async () => {
          const done = await matching.moveFiles(id, body, false);
          p.done("Moved " + plural(done.files.length, "file") + " of " + p.item.series_title + ".");
        },
      });
    });
  const keep = () =>
    act("keep", async () => {
      await matching.keepNumbering(id);
      p.done(p.item.series_title + ", season " + p.item.season_number + ", stays as it is.");
    });
  const undo = () =>
    act("undo", async () => {
      await matching.undoMove(id);
      await state.refresh();
    });
  return (
    <Modal
      label="Compare the episodes of a season"
      title={p.item.series_title}
      eyebrow={"Season " + p.item.season_number}
      closeId="numbering-close"
      close={p.close}
      width={860}
      tall
    >
      <View style={{ gap: 14, padding: 20, flex: 1, minHeight: 0 }}>
        <Text style={type.body}>
          Files with two matching clues are ticked. Play the start of the others before you tick
          them.
        </Text>
        <Pending live={state} id="numbering" what="the episodes of this season" />
        {error() ? <Notice id="numbering-error" tone="poor" text={error()} /> : null}
        <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 12 }}>
          <Each of={shown()} key={(f) => f.file_id}>
            {(f) => {
              const on = () => ticked(f());
              return (
                <Tap
                  id={"numbering-file-" + f().file_id}
                  label={f().file_name}
                  selected={on()}
                  disabled={!movable(f()) || !!busy()}
                  press={() => toggle(untracked(f))}
                  style={{
                    gap: 12,
                    padding: 14,
                    borderRadius: radius.button,
                    borderWidth: 1,
                    borderColor: on() ? ink.accent : ink.rule,
                    backgroundColor: ink.raised,
                  }}
                >
                  <View style={[row, { gap: 10 }]}>
                    <Icon
                      name={on() ? "check" : "close"}
                      size={15}
                      color={on() ? ink.accent : ink.muted}
                    />
                    <Text style={[type.meta, { flex: 1, minWidth: 0, numberOfLines: 1 }]}>
                      {f().file_name}
                    </Text>
                    <Text style={type.meta}>{minutes(f().duration_ms)}</Text>
                    {f().current[0]?.id
                      ? (
                        <Button
                          small
                          quiet
                          id={"numbering-play-" + f().file_id}
                          label="Play"
                          press={() => {
                            resume = { item: p.item, taps: untracked(taps) };
                            playFile(f().current[0]!.id!, f().file_id, p.item.series_title);
                          }}
                        />
                      )
                      : null}
                  </View>
                  <View style={[row, { gap: 18, alignItems: "flex-start", flexWrap: "wrap" }]}>
                    <EpisodeSide title="Now" list={f().current} tone={ink.muted} />
                    {f().disagrees
                      ? <EpisodeSide title="Seems to be" list={f().proposed} tone={ink.accent} />
                      : null}
                  </View>
                  {f().disagrees ? <Text style={type.meta}>{f().reason}</Text> : null}
                  {clues(f()) ? <Text style={type.meta}>{clues(f())}</Text> : null}
                  {f().disagrees && !movable(f())
                    ? (
                      <Text style={[type.meta, { color: ink.fair }]}>
                        This library has no episode to move it to.
                      </Text>
                    )
                    : null}
                  {shares(f())
                    ? (
                      <Text style={[type.meta, { color: ink.fair }]}>
                        Another file is already there. Both stay, as versions of one episode.
                      </Text>
                    )
                    : null}
                </Tap>
              );
            }}
          </Each>
          {files().length > shown().length || everything()
            ? (
              <Button
                small
                quiet
                id="numbering-all"
                label={everything()
                  ? "Show only the doubtful files"
                  : "Show all " + plural(files().length, "file")}
                press={() => everything.set(!untracked(everything))}
              />
            )
            : null}
        </Scroll>
        <View style={[row, { gap: 10, flexWrap: "wrap", justifyContent: "flex-end" }]}>
          {state.data()?.undo_files
            ? (
              <Button
                quiet
                id="numbering-undo"
                label={busy() === "undo"
                  ? "Undoing…"
                  : "Undo the last move (" + state.data()!.undo_files + ")"}
                disabled={!!busy()}
                press={() => void undo()}
              />
            )
            : null}
          <Button
            id="numbering-keep"
            label={busy() === "keep" ? "Saving…" : "All files are right"}
            disabled={!!busy() || !state.data()}
            press={() => void keep()}
          />
          <Button
            primary
            id="numbering-move"
            label={busy() === "move" ? "Checking…" : "Move " + plural(chosen().length, "file")}
            disabled={!!busy() || !chosen().length || state.data()?.pending}
            press={() => void move()}
          />
        </View>
      </View>
      {confirm.view()}
    </Modal>
  );
}

/** Quiet when every season of the library is fine. */
export function SeasonQueue(p: { library: string; changed?: () => void }) {
  const size = signal(25);
  const state = live(() => matching.seasons(p.library, untracked(size)));
  const back = resume;
  resume = undefined;
  const open = signal<matching.SeasonIssue[]>(back ? [back.item] : []);
  const result = outcome();
  const said = signal(false);
  // The first comparison takes a while, so ask until it is complete.
  let asks = 0;
  effect(() => {
    if (!state.data()?.pending || asks++ >= 60) return;
    const timer = setTimeout(() => void state.refresh(), 3000);
    return () => clearTimeout(timer);
  });
  return (
    <>
      {state.data()?.seasons.length || state.data()?.pending || state.error() || said()
        ? (
          <Part
            id="season-queue"
            title="Episodes that may be mixed up"
            note={state.data()?.total ? String(state.data()!.total) : undefined}
          >
            <Pending live={state} id="season-queue" what="the seasons" />
            {result.view("season-result")}
            {state.data()?.pending
              ? (
                <Text accessibilityLiveRegion="polite" style={type.meta}>
                  Comparing the files with their titles and IDs. The first time takes up to a
                  minute.
                </Text>
              )
              : null}
            <Each of={state.data()?.seasons ?? []} key={(s) => s.season_id}>
              {(s) => (
                <View
                  testID={"season-" + s().season_id}
                  style={[card, row, { gap: 14, padding: 12, flexWrap: "wrap" }]}
                >
                  <View style={{ width: 48, height: 72 }}>
                    <ArtView src={s().poster ?? undefined} radius={6} fallbackIcon="movie" />
                  </View>
                  <View style={{ flex: 1, minWidth: narrow() ? 180 : 260, gap: 3 }}>
                    <Text style={type.label}>
                      {s().series_title + "  ·  Season " + s().season_number}
                    </Text>
                    <Text style={[type.meta, { numberOfLines: 3 }]}>{s().reason}</Text>
                    <Text style={[type.mono, { fontSize: 11 }]}>{strength(s())}</Text>
                  </View>
                  <Button
                    small
                    id={"season-compare-" + s().season_id}
                    label="Compare"
                    press={() => open.set([s()])}
                  />
                </View>
              )}
            </Each>
            {(state.data()?.total ?? 0) > (state.data()?.seasons.length ?? 0)
              ? (
                <More
                  id="season-more"
                  more
                  busy={state.loading()}
                  press={() => {
                    size.set(Math.min(200, untracked(size) + 25));
                    void state.refresh();
                  }}
                />
              )
              : null}
          </Part>
        )
        : null}
      <Each of={open()} key={(s) => s.season_id}>
        {(s) => (
          <SeasonFiles
            item={s()}
            taps={back?.item.season_id === s().season_id ? back.taps : undefined}
            close={() => open.set([])}
            done={(text) => {
              open.set([]);
              said.set(true);
              result.say(text);
              void state.refresh();
              p.changed?.();
            }}
          />
        )}
      </Each>
    </>
  );
}
