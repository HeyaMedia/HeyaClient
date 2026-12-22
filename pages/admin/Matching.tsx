// The decisions that wait for a person: items with several possible records,
// and files whose name says too little to place them.
import { computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { describe } from "../../api/client";
import type { ReviewRow } from "../../api/libraryReview";
import { live } from "../../api/live";
import * as admin from "../../api/admin";
import * as matching from "../../api/matching";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { ink, radius, row, type } from "../../theme";
import { named, plural } from "./format";
import {
  Badge,
  Choices,
  confirmation,
  Field,
  Freshness,
  More,
  narrow,
  Notice,
  outcome,
  Part,
  Pending,
} from "./parts";

const card = {
  borderRadius: radius.card,
  borderWidth: 1,
  borderColor: ink.rule,
  backgroundColor: ink.surface,
  overflow: "hidden" as const,
};
const square = (kind: string) =>
  ["album", "release", "release_group", "artist", "recording", "track"].includes(kind);
const facts = (list: (string | number | null | undefined | false)[]) =>
  list.filter(Boolean).join("  ·  ");

const length = (ms: number) => {
  const all = Math.round(ms / 1000);
  const [h, m, sec] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? h + ":" + two(m) + ":" + two(sec) : m + ":" + two(sec);
};

/** One possible record, as a picture with what speaks for and against it. */
function CandidateCard(p: {
  id: string;
  item: matching.Candidate;
  busy: boolean;
  disabled: boolean;
  choose: () => void;
}) {
  const wide = () => square(p.item.kind);
  return (
    <Tap
      id={p.id}
      label={"Choose " + p.item.title + (p.item.year ? ", " + p.item.year : "")}
      disabled={p.disabled}
      press={p.choose}
      style={[row, {
        width: narrow() ? "100%" : 330,
        gap: 14,
        padding: 10,
        alignItems: "flex-start",
        borderRadius: radius.button,
        borderWidth: 1,
        borderColor: p.item.sure ? ink.good : ink.rule,
        backgroundColor: ink.raised,
        opacity: p.disabled && !p.busy ? 0.5 : 1,
      }]}
    >
      <View style={{ width: 74, height: wide() ? 74 : 111 }}>
        <ArtView
          src={p.item.poster ?? undefined}
          radius={6}
          fallbackIcon={wide() ? "music" : "movie"}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.label, { numberOfLines: 2 }]}>{p.item.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {facts([
            p.item.artist,
            p.item.year,
            p.item.runtime_minutes && p.item.runtime_minutes + " min",
          ]) || (p.item.note ? "" : p.item.details_pending ? "Reading…" : named(p.item.kind))}
        </Text>
        {p.item.note ? <Text style={[type.meta, { numberOfLines: 2 }]}>{p.item.note}</Text> : null}
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 3 }]}>
          {p.item.why.join(" ")}
        </Text>
        <Text style={[type.meta, { fontWeight: 700, color: ink.accent, paddingTop: 2 }]}>
          {p.busy ? "Saving…" : "Use this"}
        </Text>
      </View>
    </Tap>
  );
}

function Undecided(p: {
  item: ReviewRow;
  chosen: (text: string) => void;
  open: () => void;
}) {
  const busy = signal("");
  const error = signal("");
  const all = signal(false);
  async function choose(candidate: matching.Candidate) {
    if (untracked(busy)) return;
    busy.set(candidate.choice);
    error.set("");
    try {
      await admin.selectLookup(p.item.id, candidate.choice);
      p.chosen(p.item.title + " is now " + candidate.title + ".");
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set("");
    }
  }
  const shown = () => all() ? p.item.candidates : p.item.candidates.slice(0, 6);
  return (
    <View testID={"undecided-" + p.item.id} style={[card, { padding: 16, gap: 14 }]}>
      <View style={[row, { gap: 14, alignItems: "flex-start", flexWrap: "wrap" }]}>
        <View style={{ flex: 1, minWidth: 220, gap: 4 }}>
          <Text style={[type.mono, { color: ink.accent }]}>
            {facts([named(p.item.kind), plural(p.item.files, "file")]).toUpperCase()}
          </Text>
          <Text style={type.title}>
            {facts([p.item.title, p.item.context, p.item.year])}
          </Text>
          <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
            {p.item.path || p.item.folder || p.item.evidence}
          </Text>
        </View>
        <Button
          small
          quiet
          id={"undecided-other-" + p.item.id}
          label="Something else"
          press={p.open}
        />
      </View>
      {error() ? <Notice tone="poor" text={error()} /> : null}
      <View style={[row, { gap: 10, flexWrap: "wrap", alignItems: "stretch" }]}>
        <Each of={shown()} key={(c) => c.choice}>
          {(c, i) => (
            <CandidateCard
              id={"candidate-" + p.item.id + "-" + i()}
              item={c()}
              busy={busy() === c().choice}
              disabled={!!busy() || !p.item.enabled}
              choose={() => void choose(c())}
            />
          )}
        </Each>
      </View>
      {p.item.candidates_pending && !p.item.candidates.length
        ? <Text style={type.meta}>Reading the possible matches…</Text>
        : null}
      {p.item.candidates.length > shown().length
        ? (
          <Button
            small
            quiet
            label={"Show all " + p.item.candidates.length}
            press={() => all.set(true)}
          />
        )
        : null}
    </View>
  );
}

/** Items of one library with several possible records. Quiet when there are none. */
export function MatchQueue(p: {
  library: string;
  name: string;
  open: (item: ReviewRow) => void;
  changed?: () => void;
  /** Says so when nothing waits, instead of showing nothing. */
  always?: boolean;
}) {
  const size = signal(25);
  const state = live(() => matching.undecided(p.library, 0, untracked(size)));
  const gone = signal<string[]>([]);
  const rows = computed(() => (state.data()?.rows ?? []).filter((r) => !gone().includes(r.id)));
  const total = () => Math.max(0, (state.data()?.counts?.total ?? 0) - gone().length);
  // The list arrives before the server has read every record, so ask a few more times.
  let asks = 0;
  effect(() => {
    if (
      !state.data()?.rows.some((r) =>
        r.candidates_pending || r.candidates.some((c) => c.details_pending)
      )
    ) return;
    if (asks++ >= 6) return;
    const timer = setTimeout(() => void state.refresh(), 2500);
    return () => clearTimeout(timer);
  });
  const result = outcome();
  const confirm = confirmation();
  const checking = signal(false);
  async function certain() {
    if (untracked(checking)) return;
    checking.set(true);
    try {
      const plan = await matching.approveCertain(p.library, true);
      const ids = plan.accepted.map((a) => a.id);
      if (!ids.length) {
        return result.say("No item has just one candidate that fits. Each needs a look.", "quiet");
      }
      const names = plan.accepted.slice(0, 12).map((a) =>
        a.title + " → " + facts([a.candidate, a.candidate_artist, a.candidate_year])
      );
      confirm.ask({
        title: "Accept " + plural(ids.length, "match", "matches") + "?",
        text: names.join("\n") +
          (ids.length > names.length ? "\nand " + (ids.length - names.length) + " more" : "") +
          "\n\nThe other items stay in this list.",
        action: "Accept",
        run: async () => {
          const done = await matching.approveCertain(p.library, false, ids);
          result.say("Accepted " + plural(done.accepted.length, "match", "matches") + ".");
          await state.refresh();
          p.changed?.();
        },
      });
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      checking.set(false);
    }
  }
  return (
    <>
      {rows().length || p.always || state.error()
        ? (
          <Part
            id={"queue-" + p.library}
            title={p.always ? "Waiting for your choice" : p.name}
            note={total() ? String(total()) : undefined}
            extra={rows().length
              ? (
                <Button
                  small
                  id={"accept-certain-" + p.library}
                  icon="check"
                  label={checking() ? "Checking…" : "Accept the clear ones"}
                  disabled={checking()}
                  press={() => void certain()}
                />
              )
              : undefined}
          >
            <Pending live={state} id={"queue-" + p.library} what={"the choices in " + p.name} />
            <Freshness live={state} id={"queue-" + p.library} />
            {result.view("queue-result-" + p.library)}
            <Each of={rows()} key={(r) => r.id}>
              {(r) => (
                <Undecided
                  item={r()}
                  open={() => p.open(r())}
                  chosen={(text) => {
                    gone.set([...untracked(gone), r().id]);
                    result.say(text + " Heya reads its details next.");
                    p.changed?.();
                  }}
                />
              )}
            </Each>
            {state.data() && !rows().length
              ? <Text style={type.meta}>Nothing waits for a choice in this library.</Text>
              : null}
            {total() > rows().length
              ? (
                <More
                  id={"queue-more-" + p.library}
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
      {confirm.view()}
    </>
  );
}

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const digits = (text: string) => /^\d{1,4}$/.test(text) ? Number(text) : undefined;

function Num(p: { id: string; label: string; value: string; change: (v: string) => void }) {
  return (
    <View style={{ gap: 3, alignItems: "center" }}>
      <Text style={[type.mono, { fontSize: 9.5 }]}>{p.label.toUpperCase()}</Text>
      <Input
        testID={p.id}
        accessibilityLabel={p.label}
        value={p.value}
        onChange={(e) => p.change(e.value.replace(/\D/g, "").slice(0, 4))}
        style={{
          width: 54,
          height: 34,
          textAlign: "center",
          borderRadius: 7,
          borderWidth: 1,
          borderColor: digits(p.value) === undefined ? ink.poor : ink.rule,
          backgroundColor: ink.page,
          color: ink.text,
          caretColor: ink.accent,
        }}
      />
    </View>
  );
}

/** Finds the title that files belong to, then the place of each file in it. */
function AssignFiles(p: {
  library: string;
  kind: string;
  files: matching.LooseFile[];
  close: () => void;
  done: (text: string) => void;
}) {
  const list = untracked(() => p.files);
  const kind = untracked(() => p.kind);
  const music = kind === "music";
  const series = kind === "tv" || kind === "anime";
  const first = list[0]!;
  const folder = first.folder.split("/").filter(Boolean);
  const query = signal(
    (music ? first.album : first.parsed.title) || folder.at(-1) || "",
  );
  const artist = signal((music && first.album_artist) || "");
  const found = signal<Awaited<ReturnType<typeof matching.findTitles>> | null>(null);
  const target = signal<{ provider_id: string; title: string } | null>(null);
  const known = signal<matching.MatchPart[]>([]);
  const busy = signal("");
  const searching = signal(false);
  const error = signal("");
  // Where each file goes: season and episode, or disc and song.
  const places = signal(list.map((f, i) => ({
    group: String((series ? f.parsed.season : f.parsed.disc) ?? 1),
    number: String((series ? f.parsed.episodes[0] : f.parsed.track) ?? i + 1),
  })));
  const place = (i: number, patch: Partial<{ group: string; number: string }>) =>
    places.set(untracked(places).map((x, at) => at === i ? { ...x, ...patch } : x));
  const partOf = (i: number) => {
    const at = places()[i]!;
    return known().find((x) =>
      (series ? x.kind === "episode" : x.kind === "song") &&
      (series ? x.season : x.disc ?? 1) === digits(at.group) && x.number === digits(at.number)
    );
  };
  const ready = () =>
    !series && !music ||
    places().every((x) => digits(x.group) !== undefined && digits(x.number) !== undefined);
  async function act(what: string, work: () => Promise<void>) {
    if (untracked(busy)) return;
    busy.set(what);
    error.set("");
    try {
      await work();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set("");
    }
  }
  // The newest search wins, so a slow one does not hold up a better spelling.
  let turn = 0;
  async function search() {
    const q = untracked(query).trim();
    if (!q) return;
    const mine = ++turn;
    searching.set(true);
    error.set("");
    try {
      const hits = await matching.findTitles(p.library, q, untracked(artist).trim());
      if (mine === turn) found.set(hits);
    } catch (e) {
      if (mine === turn) error.set(describe(e));
    } finally {
      if (mine === turn) searching.set(false);
    }
  }
  /** The episodes of the seasons in question, or the songs of the edition that fits best. */
  async function inside(record: string): Promise<matching.MatchPart[]> {
    const top = await matching.parts(p.library, record);
    const seasons = new Set(untracked(places).map((x) => digits(x.group)));
    const groups = top.filter((x) =>
      x.provider_id && (series ? seasons.has(x.season ?? undefined) : x.kind === "release")
    ).slice(0, 8);
    if (!groups.length) return top;
    const lists = await Promise.all(
      groups.map((g) => matching.parts(p.library, g.provider_id!).catch(() => [])),
    );
    if (series) return lists.flat();
    return lists.reduce((best, x) =>
      x.length && (!best.length ||
          Math.abs(x.length - list.length) < Math.abs(best.length - list.length))
        ? x
        : best, []);
  }
  const pick = (hit: { provider_id: string; title: string }) =>
    act(hit.provider_id, async () => {
      known.set(series || music ? await inside(hit.provider_id) : []);
      target.set(hit);
    });
  const save = () =>
    act("save", async () => {
      const at = untracked(places);
      const to = untracked(target)!;
      await matching.assign(
        p.library,
        to.provider_id,
        list.map((f, i) => ({
          file_id: f.file_id,
          ...(series
            ? { season: digits(at[i]!.group), episodes: [digits(at[i]!.number)!] }
            : music
            ? {
              disc: digits(at[i]!.group),
              track: digits(at[i]!.number),
              title: untracked(() => partOf(i))?.title,
            }
            : list.length > 1
            ? { part: i + 1 }
            : {}),
        })),
      );
      p.done(
        plural(list.length, "file") + " now belong" + (list.length === 1 ? "s" : "") + " to " +
          to.title + ".",
      );
    });
  void search();
  return (
    <Modal
      form
      tall
      label="Assign files"
      eyebrow={plural(list.length, "file").toUpperCase()}
      title={target() ? target()!.title : "Which title is this?"}
      closeId="close-assign"
      close={p.close}
      width={760}
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 14 }}>
        {error() ? <Notice id="assign-error" tone="poor" text={error()} /> : null}
        {target()
          ? (
            <>
              <Text style={type.meta}>
                {series
                  ? "Check the season and episode of each file."
                  : music
                  ? "Check the disc and number of each song. The album goes to the artist it credits."
                  : "The file becomes this movie. Your choice stays through later scans."}
              </Text>
              <Each of={list.map((f, i) => ({ f, i }))} key={(x) => x.f.file_id}>
                {(x) => (
                  <View style={[row, { gap: 12, minHeight: 58 }]}>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={[type.label, { numberOfLines: 1 }]}>{base(x().f.path)}</Text>
                      <Text
                        style={[type.meta, {
                          numberOfLines: 1,
                          color: (series || music) && !partOf(x().i) ? ink.fair : ink.muted,
                        }]}
                      >
                        {facts([
                          series || music
                            ? partOf(x().i)?.title ??
                              (known().length ? "No such number in the record" : "")
                            : "",
                          x().f.duration_ms ? length(x().f.duration_ms!) + " in the file" : "",
                          partOf(x().i)?.duration_ms
                            ? length(partOf(x().i)!.duration_ms!) + " in the record"
                            : "",
                        ])}
                      </Text>
                    </View>
                    {series || music
                      ? (
                        <>
                          <Num
                            id={"place-group-" + x().i}
                            label={series ? "Season" : "Disc"}
                            value={places()[x().i]!.group}
                            change={(v) => place(x().i, { group: v })}
                          />
                          <Num
                            id={"place-number-" + x().i}
                            label={series ? "Episode" : "Song"}
                            value={places()[x().i]!.number}
                            change={(v) => place(x().i, { number: v })}
                          />
                        </>
                      )
                      : null}
                  </View>
                )}
              </Each>
              <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
                <Button
                  id="assign-back"
                  label="Back"
                  disabled={!!busy()}
                  press={() => target.set(null)}
                />
                <Button
                  primary
                  id="assign-save"
                  label={busy() ? "Saving…" : "Assign"}
                  disabled={!!busy() || !ready()}
                  press={() => void save()}
                />
              </View>
            </>
          )
          : (
            <>
              <Text style={[type.meta, { numberOfLines: 2 }]}>{first.path}</Text>
              <View style={[row, { gap: 10, alignItems: "flex-end" }]}>
                {music
                  ? (
                    <Field
                      id="assign-artist"
                      label="Artist"
                      value={artist()}
                      change={(v) => artist.set(v)}
                      submit={() => void search()}
                    />
                  )
                  : null}
                <Field
                  id="assign-search"
                  label={music ? "Album" : series ? "Series" : "Movie"}
                  value={query()}
                  change={(v) => query.set(v)}
                  submit={() => void search()}
                />
                <Button
                  id="assign-find"
                  icon="search"
                  label={searching() ? "Searching…" : "Search"}
                  disabled={!!busy() || !query().trim()}
                  press={() => void search()}
                />
              </View>
              {found() && !found()!.length
                ? <Text style={type.meta}>Nothing found. Try another spelling or fewer words.</Text>
                : null}
              <Each of={found() ?? []} key={(h) => h.provider_id}>
                {(h, i) => (
                  <Tap
                    id={"assign-hit-" + i()}
                    label={"Use " + h().title}
                    disabled={!!busy()}
                    press={() => void pick(h())}
                    style={[row, {
                      gap: 14,
                      padding: 10,
                      borderRadius: radius.button,
                      backgroundColor: ink.raised,
                    }]}
                  >
                    <View style={{ width: 52, height: music ? 52 : 78 }}>
                      <ArtView
                        src={h().poster ?? undefined}
                        radius={6}
                        fallbackIcon={music ? "music" : "movie"}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={[type.label, { numberOfLines: 2 }]}>{h().title}</Text>
                      <Text style={type.meta}>
                        {facts([
                          h().artist,
                          h().year,
                          h().runtime_minutes && h().runtime_minutes + " min",
                          h().item_id && "Already in this library",
                        ])}
                      </Text>
                    </View>
                    {busy() === h().provider_id ? <Text style={type.meta}>Opening…</Text> : null}
                  </Tap>
                )}
              </Each>
            </>
          )}
      </Scroll>
    </Modal>
  );
}

/** A file with a tick, and what it belongs to. */
function FileTick(p: { file: matching.LooseFile; on: boolean; press: () => void }) {
  return (
    <Tap
      id={"loose-" + p.file.file_id}
      selected={p.on}
      label={base(p.file.path)}
      press={p.press}
      style={[row, { gap: 12, minHeight: 44 }]}
    >
      <View
        style={[row, {
          width: 18,
          height: 18,
          justifyContent: "center",
          borderRadius: 5,
          borderWidth: 1,
          borderColor: ink.muted,
          backgroundColor: p.on ? ink.primary : ink.clear,
        }]}
      >
        {p.on ? <Icon name="check" size={12} color={ink.page} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[type.body, { color: ink.text, numberOfLines: 1 }]}>
          {base(p.file.path)}
        </Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
          {p.file.items.map((i) => i.label).join(", ") || p.file.reason_text || ""}
        </Text>
      </View>
      {p.file.assigned ? <Badge label="By hand" tone="accent" /> : null}
    </Tap>
  );
}

/** The files of one item, to move them to the title they really belong to. */
export function ItemFiles(p: { library: string; id: string; kind: string }) {
  const library = untracked(() => p.library);
  const state = live(() => matching.itemFiles(library, untracked(() => p.id)));
  const skipped = signal<string[]>([]);
  const assigning = signal<matching.LooseFile[]>([]);
  const result = outcome();
  const files = computed(() => state.data()?.files ?? []);
  const ticked = computed(() => files().filter((f) => !skipped().includes(f.file_id)));
  const byHand = computed(() => ticked().filter((f) => f.assigned));
  function toggle(id: string) {
    const now = untracked(skipped);
    skipped.set(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }
  async function release() {
    try {
      const done = await matching.unassign(library, untracked(byHand).map((f) => f.file_id));
      result.say(plural(done.file_ids.length, "file") + " follow the file name again.");
      await state.refresh();
    } catch (e) {
      result.say(describe(e), "poor");
    }
  }
  return (
    <>
      <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 20, gap: 8 }}>
        <Text style={type.meta}>
          Move files that belong somewhere else. Nothing changes on disk, and later scans keep your
          choice.
        </Text>
        <Pending live={state} id="item-files" what="the files" />
        {result.view("item-files-result")}
        <Each of={files()} key={(f) => f.file_id}>
          {(f) => (
            <FileTick
              file={f()}
              on={!skipped().includes(f().file_id)}
              press={() => toggle(f().file_id)}
            />
          )}
        </Each>
        {(state.data()?.total ?? 0) > files().length
          ? (
            <Text style={type.meta}>
              {"Only the first " + files().length +
                " files are listed. Open an album or a season for the rest."}
            </Text>
          )
          : null}
      </Scroll>
      <View
        style={[row, {
          gap: 10,
          padding: 16,
          justifyContent: "flex-end",
          borderTopWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        {byHand().length
          ? (
            <Button
              id="item-files-undo"
              label="Follow the file names again"
              press={() => void release()}
            />
          )
          : null}
        <Button
          primary
          id="item-files-move"
          label={"Move " + plural(ticked().length, "file")}
          disabled={!ticked().length}
          press={() => assigning.set(untracked(ticked))}
        />
      </View>
      <Each of={assigning().length ? [assigning()] : []} key={(f) => f[0]!.file_id}>
        {(f) => (
          <AssignFiles
            library={library}
            kind={p.kind}
            files={f()}
            close={() => assigning.set([])}
            done={(text) => {
              assigning.set([]);
              result.say(text);
              void state.refresh();
            }}
          />
        )}
      </Each>
    </>
  );
}

/** Files that no title was found for, by folder, and those a person placed. */
export function LooseFiles(p: { library: string; kind: string; changed?: () => void }) {
  const mode = signal<"unrecognized" | "assigned">("unrecognized");
  const query = signal("");
  const size = signal(100);
  const state = live(() =>
    matching.files(p.library, untracked(mode), untracked(query).trim(), untracked(size))
  );
  const skipped = signal<string[]>([]);
  const assigning = signal<matching.LooseFile[]>([]);
  const result = outcome();
  const folders = computed(() => {
    const by = new Map<string, matching.LooseFile[]>();
    for (const f of state.data()?.files ?? []) by.set(f.folder, [...by.get(f.folder) ?? [], f]);
    return [...by].map(([name, files]) => ({ name, files }));
  });
  const ticked = (files: matching.LooseFile[]) =>
    files.filter((f) => !skipped().includes(f.file_id));
  function toggle(id: string) {
    const now = untracked(skipped);
    skipped.set(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }
  async function release(files: matching.LooseFile[]) {
    try {
      const done = await matching.unassign(p.library, files.map((f) => f.file_id));
      result.say(plural(done.file_ids.length, "file") + " follow the file name again.");
      await state.refresh();
      p.changed?.();
    } catch (e) {
      result.say(describe(e), "poor");
    }
  }
  return (
    <Part
      id="loose-files"
      title="Files"
      note={state.data() ? String(state.data()!.total) : undefined}
      extra={
        <Choices
          id="loose-mode"
          items={[
            { id: "unrecognized", label: "Not recognized" },
            { id: "assigned", label: "Placed by hand" },
          ]}
          value={mode()}
          choose={(v) => {
            mode.set(v as "unrecognized" | "assigned");
            void state.refresh();
          }}
        />
      }
    >
      <Pending live={state} id="loose-files" what="the files" />
      {result.view("loose-result")}
      {(state.data()?.total ?? 0) > 20 || query()
        ? (
          <Field
            id="loose-search"
            label="Find a file"
            value={query()}
            change={(v) => query.set(v)}
            submit={() => void state.refresh()}
          />
        )
        : null}
      <Each of={folders()} key={(f) => f.name}>
        {(f) => (
          <View style={[card, { padding: 14, gap: 6 }]}>
            <View style={[row, { gap: 12, minHeight: 40 }]}>
              <Icon name="folder" size={16} color={ink.muted} />
              <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>
                {f().name || "Top folder"}
              </Text>
              {mode() === "assigned"
                ? (
                  <Button
                    small
                    label="Undo"
                    disabled={!ticked(f().files).length}
                    press={() => void release(ticked(f().files))}
                  />
                )
                : (
                  <Button
                    small
                    label={"Assign " + plural(ticked(f().files).length, "file")}
                    disabled={!ticked(f().files).length}
                    press={() => assigning.set(ticked(f().files))}
                  />
                )}
            </View>
            <Each of={f().files} key={(x) => x.file_id}>
              {(x) => (
                <FileTick
                  file={x()}
                  on={!skipped().includes(x().file_id)}
                  press={() => toggle(x().file_id)}
                />
              )}
            </Each>
          </View>
        )}
      </Each>
      {state.data() && !state.data()!.files.length
        ? (
          <Text style={type.meta}>
            {mode() === "assigned"
              ? "No file was placed by hand."
              : "Every file in this library belongs to a title."}
          </Text>
        )
        : null}
      {(state.data()?.total ?? 0) > (state.data()?.files.length ?? 0)
        ? (
          <More
            id="loose-more"
            more
            busy={state.loading()}
            press={() => {
              size.set(Math.min(200, untracked(size) + 100));
              void state.refresh();
            }}
          />
        )
        : null}
      <Each of={assigning().length ? [assigning()] : []} key={(f) => f[0]!.file_id}>
        {(f) => (
          <AssignFiles
            library={p.library}
            kind={p.kind}
            files={f()}
            close={() => assigning.set([])}
            done={(text) => {
              assigning.set([]);
              result.say(text);
              void state.refresh();
              p.changed?.();
            }}
          />
        )}
      </Each>
    </Part>
  );
}
