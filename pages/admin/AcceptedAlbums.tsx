// The albums that the server matched by itself, each with a way back.
import { cleanup, computed, List, signal, Text, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import { describe } from "../../api/client";
import type { ReviewRow } from "../../api/libraryReview";
import { live } from "../../api/live";
import * as matching from "../../api/matching";
import { Button } from "../../components/Controls";
import { ink, row, type } from "../../theme";
import { count, when } from "./format";
import { compared, facts, Half } from "./matchParts";
import { confirmation, Fold, More, narrow, Notice, outcome, Pending } from "./parts";

const pageSize = 50;

/** Folded, with the number in its title. Nothing shows when the server accepted none. */
export function AcceptedAlbums(p: { library: string; changed: () => void }) {
  const state = live(() => matching.automatic(p.library, { limit: 1 }));
  /** The list knows the number better once it is open. */
  const total = signal<number | undefined>(undefined);
  // A server without this list answers with the usual queue, which names no batch.
  const size = () => total() ?? (state.data()?.batch ? state.data()!.counts?.total ?? 0 : 0);
  const shown = computed(() => size() > 0 || total() !== undefined);
  return (
    <>
      {shown()
        ? (
          <Fold
            id={"accepted-" + p.library}
            title={t("Accepted automatically  {size}", { size: count(size()) })}
            about={t("Albums that Heya matched by itself, because everything agreed.")}
          >
            <Accepted library={p.library} changed={p.changed} count={(n) => total.set(n)} />
          </Fold>
        )
        : null}
    </>
  );
}

function Accepted(p: { library: string; changed: () => void; count: (n: number) => void }) {
  const rows = signal<ReviewRow[]>([]);
  const total = signal(0);
  const undoing = signal<ReadonlySet<string>>(new Set());
  const paging = signal(false);
  const error = signal("");
  const result = outcome();
  const confirm = confirmation();
  let batch = "";
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });
  const amount = (n: number) => {
    total.set(n);
    p.count(n);
  };
  async function read(offset: number, asks = 0) {
    const page = await matching.automatic(p.library, { offset, limit: pageSize });
    if (!alive) return page;
    batch = page.batch ?? "";
    const fresh = new Map(page.rows.map((r) => [r.id, r]));
    rows.update((all) => {
      if (!offset && !asks) return page.rows;
      const known = new Set(all.map((r) => r.id));
      return [
        ...all.map((r) => fresh.get(r.id) ?? r),
        ...page.rows.filter((r) => !known.has(r.id)),
      ];
    });
    amount(page.counts?.total ?? page.rows.length);
    // The rows arrive before the server has read every record, so ask a few more times.
    clearTimeout(timer);
    if (asks < 6 && page.rows.some((r) => r.candidates_pending)) {
      timer = setTimeout(() => void read(offset, asks + 1).catch(() => undefined), 2500);
    }
    return page;
  }
  const state = live(() => read(0));
  async function next() {
    if (untracked(paging)) return;
    paging.set(true);
    error.set("");
    try {
      await read(untracked(rows).length);
    } catch (e) {
      error.set(describe(e));
    } finally {
      paging.set(false);
    }
  }
  const told = ({ restored, kept }: Awaited<ReturnType<typeof matching.undo>>, one?: string) =>
    result.say(
      [
        restored.length &&
        plural(
          restored.length,
          "{one} waits for your choice again.",
          "{one} wait for your choice again.",
          { one: one ?? plural(restored.length, "{n} album", "{n} albums") },
        ),
        kept.length &&
        plural(
          kept.length,
          "{kept} changed since then and stayed as it is.",
          "{kept} changed since then and stayed as they are.",
          { kept: plural(kept.length, "{n} album", "{n} albums") },
        ),
      ].filter(Boolean).join(" ") || t("Nothing was left to take back."),
      kept.length ? "fair" : "good",
    );
  async function undo(item: ReviewRow) {
    if (untracked(undoing).has(item.id)) return;
    undoing.update((all) => new Set([...all, item.id]));
    try {
      const answer = await matching.undo(p.library, batch, [item.id]);
      if (!alive) return;
      if (answer.restored.length) {
        rows.update((all) => all.filter((r) => r.id !== item.id));
        amount(Math.max(0, untracked(total) - 1));
      }
      told(answer, item.title);
      p.changed();
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      undoing.update((all) => new Set([...all].filter((id) => id !== item.id)));
    }
  }
  const undoAll = () =>
    confirm.ask({
      title: plural(untracked(total), "Undo {n} album?", "Undo {n} albums?"),
      text: t(
        "Every album that Heya accepted by itself in this library waits for your choice again. Heya does not accept these albums by itself a second time. Albums that you changed since then stay as they are.",
      ),
      action: t("Undo all"),
      run: async () => {
        const answer = await matching.undo(p.library, batch);
        told(answer);
        await state.refresh();
        p.changed();
      },
    });
  return (
    <View style={{ gap: 10 }}>
      <Pending live={state} id={"accepted-list-" + p.library} what={t("these albums")} />
      {result.view("accepted-result-" + p.library)}
      {total()
        ? (
          <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
            <Text style={[type.meta, { flex: 1, minWidth: 240 }]}>
              {t("Your album stands first, then the record. Undo works for 30 days.")}
            </Text>
            <Button
              small
              id={"accepted-undo-all-" + p.library}
              icon="restart"
              label={t("Undo all")}
              about={t("Accepted automatically")}
              press={undoAll}
            />
          </View>
        )
        : state.data()
        ? <Text style={type.meta}>{t("No album is accepted automatically now.")}</Text>
        : null}
      <List each={rows()} viewport="parent" keyExtractor={(r) => r.id} estimatedItemSize={68}>
        {(r) => {
          const record = () => r().candidates[0];
          return (
            <View
              style={[row, { gap: 14, minHeight: 68, paddingHorizontal: 8, paddingVertical: 8 }]}
            >
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  flexDirection: narrow() ? "column" : "row",
                  gap: narrow() ? 6 : 14,
                }}
              >
                <Half title={r().title} note={facts([r().context, r().year])} />
                <Half
                  title={record()?.title ??
                    (r().candidates_pending ? t("Reading…") : t("No details"))}
                  note={record()
                    ? facts([record()!.artist, record()!.year, ...compared(record()!)])
                    : ""}
                />
                <Text
                  style={[type.meta, {
                    fontSize: 12,
                    color: ink.muted,
                    width: narrow() ? undefined : 100,
                  }]}
                >
                  {when(r().accepted_at)}
                </Text>
              </View>
              <Button
                small
                quiet
                id={"accepted-undo-" + r().id}
                label={undoing().has(r().id) ? t("Taking back…") : t("Undo")}
                about={r().title}
                disabled={undoing().has(r().id)}
                press={() => void undo(untracked(r))}
              />
            </View>
          );
        }}
      </List>
      {error() ? <Notice tone="poor" text={error()} /> : null}
      {rows().length && rows().length < total()
        ? (
          <More
            id={"accepted-more-" + p.library}
            more
            busy={paging()}
            label={t("Show more of {total}", { total: count(total()) })}
            press={() => void next()}
          />
        )
        : null}
      {confirm.view()}
    </View>
  );
}
