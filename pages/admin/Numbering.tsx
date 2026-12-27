// Seasons whose files seem to sit on the wrong episodes. One decision covers a
// season: move the ticked files, or say that the numbers are right.
import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { disagreement, seasonReason } from "../../i18n/say";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import * as matching from "../../api/matching";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { playFile } from "../../store";
import { ink, rounding, row, type } from "../../theme";
import { confirmation, More, narrow, Notice, outcome, Part, Pending, TickBox } from "./parts";
import { card } from "./matchParts";

type Slot = Pick<matching.NumberedEpisode, "season" | "number">;
const code = (e: Slot) => "S" + e.season + " E" + (e.number ?? "?");
const minutes = (ms?: number | null) => ms ? t("{n} min", { n: Math.round(ms / 60_000) }) : "";
/** The library must list the episode under the number that is sent. */
const movable = (f: matching.NumberedFile) =>
  f.disagrees && f.proposed.length > 0 &&
  f.proposed.every((e) => e.number != null && !e.numbering && e.season === f.proposed[0]!.season);

/** What the file says about itself. */
const clues = (f: matching.NumberedFile) =>
  [
    f.video_title && t("Title in the video: {videoTitle}", { videoTitle: f.video_title }),
    f.nfo_title && t("Title in the info file: {nfoTitle}", { nfoTitle: f.nfo_title }),
  ].filter(Boolean).join("\n");
/** How many files of a season have which clue. */
const strength = (s: matching.SeasonIssue) =>
  [
    s.both_files && plural(s.both_files, "{n} sure", "{n} sure"),
    s.video_title_files &&
    plural(s.video_title_files, "{n} by the title in the video", "{n} by the title in the video"),
    s.id_files && plural(s.id_files, "{n} by the ID only", "{n} by the ID only"),
  ].filter(Boolean).join("  ·  ");

function EpisodeSide(p: { title: string; list: matching.NumberedEpisode[]; tone: string }) {
  return (
    <View style={{ flex: 1, minWidth: 200, gap: 8 }}>
      <Text style={[type.mono, { fontSize: 10, color: p.tone }]}>{capitals(p.title)}</Text>
      <Each of={p.list} key={(e, i) => (e.id ?? "") + code(e) + i}>
        {(e) => (
          <View style={[row, { gap: 10, alignItems: "flex-start" }]}>
            <View style={{ width: 96, height: 54 }}>
              <ArtView src={e().still ?? undefined} radius={5} fallbackIcon="movie" />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={[type.label, { numberOfLines: 2 }]}>{e().title || t("No title")}</Text>
              <Text style={[type.meta, { fontSize: 12 }]}>
                {[code(e()), minutes(e().duration_ms)].filter(Boolean).join("  ·  ")}
              </Text>
            </View>
          </View>
        )}
      </Each>
      {p.list.length ? null : <Text style={type.meta}>{t("Not known")}</Text>}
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
        plural(c.progress, "{n} watched state or position", "{n} watched states and positions"),
        c.plays && plural(c.plays, "{n} play", "{n} plays"),
        c.list_items && plural(c.list_items, "{n} playlist entry", "{n} playlist entries"),
        c.edits && plural(c.edits, "{n} episode with your edits", "{n} episodes with your edits"),
      ].filter(Boolean);
      confirm.ask({
        title: plural(plan.files.length, "Move {n} file?", "Move {n} files?"),
        text: along.length
          ? t("These move along: {along}. The files on disk stay as they are. You can undo this.", {
            along: along.join(", "),
          })
          : t("The files on disk stay as they are. You can undo this."),
        action: t("Move"),
        run: async () => {
          const done = await matching.moveFiles(id, body, false);
          p.done(
            plural(
              done.files.length,
              "Moved {n} file of {seriesTitle}.",
              "Moved {n} files of {seriesTitle}.",
              { seriesTitle: p.item.series_title },
            ),
          );
        },
      });
    });
  const keep = () =>
    act("keep", async () => {
      await matching.keepNumbering(id);
      p.done(
        t("{seriesTitle}, season {seasonNumber}, stays as it is.", {
          seriesTitle: p.item.series_title,
          seasonNumber: p.item.season_number,
        }),
      );
    });
  const undo = () =>
    act("undo", async () => {
      await matching.undoMove(id);
      await state.refresh();
    });
  return (
    <Modal
      label={t("Compare the episodes of a season")}
      title={p.item.series_title}
      eyebrow={t("Season {seasonNumber}", { seasonNumber: p.item.season_number })}
      closeId="numbering-close"
      close={p.close}
      width={860}
      tall
    >
      <View style={{ gap: 14, padding: 20, flex: 1, minHeight: 0 }}>
        <Text style={type.body}>
          {t(
            "Heya thinks these files have the wrong episode number. It is sure of the ticked ones. Play the start of the others before you tick them.",
          )}
        </Text>
        <Pending live={state} id="numbering" what={t("the episodes of this season")} />
        {error() ? <Notice id="numbering-error" tone="poor" text={error()} /> : null}
        <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ gap: 12 }}>
          <Each of={shown()} key={(f) => f.file_id}>
            {(f) => {
              const on = () => ticked(f());
              return (
                <Tap
                  depth="raised"
                  id={"numbering-file-" + f().file_id}
                  label={f().file_name}
                  selected={on()}
                  disabled={!movable(f()) || !!busy()}
                  press={() => toggle(untracked(f))}
                  style={{
                    gap: 12,
                    padding: 14,
                    ...rounding.button,
                    borderWidth: 1,
                    borderColor: on() ? ink.accent : ink.rule,
                    backgroundColor: ink.raised,
                  }}
                >
                  <View style={[row, { gap: 10 }]}>
                    {movable(f()) ? <TickBox on={on()} /> : null}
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
                          label={t("Play")}
                          press={() => {
                            resume = { item: p.item, taps: untracked(taps) };
                            playFile(f().current[0]!.id!, f().file_id, p.item.series_title);
                          }}
                        />
                      )
                      : null}
                  </View>
                  <View style={[row, { gap: 18, alignItems: "flex-start", flexWrap: "wrap" }]}>
                    <EpisodeSide title={t("Now")} list={f().current} tone={ink.muted} />
                    {f().disagrees
                      ? (
                        <EpisodeSide
                          title={t("Seems to be")}
                          list={f().proposed}
                          tone={ink.accent}
                        />
                      )
                      : null}
                  </View>
                  {f().disagrees
                    ? (
                      <Text style={type.meta}>
                        {f().reason_say ? disagreement(f().reason_say!) : f().reason}
                      </Text>
                    )
                    : null}
                  {clues(f()) ? <Text style={type.meta}>{clues(f())}</Text> : null}
                  {f().disagrees && !movable(f())
                    ? (
                      <Text style={[type.meta, { color: ink.fair }]}>
                        {t("This library has no episode to move it to.")}
                      </Text>
                    )
                    : null}
                  {shares(f())
                    ? (
                      <Text style={[type.meta, { color: ink.fair }]}>
                        {t("Another file is already there. Both stay, as versions of one episode.")}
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
                  ? t("Show only the doubtful files")
                  : plural(files().length, "Show all {n} file", "Show all {n} files")}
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
                  ? t("Undoing…")
                  : t("Undo the last move ({undoFiles})", { undoFiles: state.data()!.undo_files! })}
                disabled={!!busy()}
                press={() => void undo()}
              />
            )
            : null}
          <Button
            id="numbering-keep"
            label={busy() === "keep" ? t("Saving…") : t("All files are right")}
            disabled={!!busy() || !state.data()}
            press={() => void keep()}
          />
          <Button
            primary
            id="numbering-move"
            label={busy() === "move"
              ? t("Checking…")
              : plural(chosen().length, "Move {n} file", "Move {n} files")}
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
            title={t("Episodes that may be mixed up")}
            note={state.data()?.total ? String(state.data()!.total) : undefined}
          >
            <Pending live={state} id="season-queue" what={t("the seasons")} />
            {result.view("season-result")}
            {state.data()?.pending
              ? (
                <Text accessibilityLiveRegion="polite" style={type.meta}>
                  {t(
                    "Comparing the files with their titles and IDs. The first time takes up to a minute.",
                  )}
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
                      {t("{seriesTitle}  ·  Season {seasonNumber}", {
                        seriesTitle: s().series_title,
                        seasonNumber: s().season_number,
                      })}
                    </Text>
                    <Text style={[type.meta, { numberOfLines: 3 }]}>
                      {s().reason_say ? seasonReason(s().reason_say!) : s().reason}
                    </Text>
                    <Text style={[type.mono, { fontSize: 11 }]}>{strength(s())}</Text>
                  </View>
                  <Button
                    small
                    id={"season-compare-" + s().season_id}
                    label={t("Compare")}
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
