// A collection with viewing orders: its movies, shows and seasons together in
// the order to watch them, the same from Movies and from TV. A collection
// without orders shows as a filtered library instead.
import { computed, effect, type JSX, List, signal, Text, untracked, View } from "nsh";
import { hydrate } from "../api/catalog";
import { sessionVersion } from "../api/client";
import {
  chooseOrder,
  chosenOrder,
  type CollectionOrders,
  type OrderItem,
  readOrders,
} from "../api/collections";
import { Card, type Preview, titlePreview } from "../components/Cards";
import { Button } from "../components/Controls";
import type { ScreenTitle, Series } from "../model";
import { Path, sectionPart } from "../components/Path";
import { current, openSeason, openTitle, playing, playRoot } from "../store";
import {
  compact,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  tileWidth,
  type as text,
} from "../theme";
import { Pick } from "./admin/parts";

const finished = (item: OrderItem) => item.parts > 0 && item.watched >= item.parts;
/** "Episodes 1–8", "Episodes 9 onward", or nothing for a whole season. `short` fits a card: "E1–8". */
function episodes(item: OrderItem, short = false) {
  const { first_episode: first, last_episode: last } = item;
  if (first == null && last == null) return "";
  if (short) return "E" + (first ?? 1) + (last === first ? "" : last == null ? "+" : "–" + last);
  if (last == null) return "Episodes " + first + " onward";
  return (first ?? 1) === last ? "Episode " + last : "Episodes " + (first ?? 1) + "–" + last;
}

/** Reads the orders, and once more after something was played. */
function useOrders(id: string) {
  const answer = signal<CollectionOrders | undefined>(undefined);
  const ready = signal(false);
  const titles = signal<ReadonlyMap<string, ScreenTitle>>(new Map());
  const played = computed(() => playing()?.id);
  effect(() => {
    played();
    const session = sessionVersion();
    let gone = false;
    const valid = () => !gone && session === untracked(sessionVersion);
    const read = async () => {
      try {
        const next = await readOrders(id);
        if (!valid()) return;
        answer.set(next);
        ready.set(true);
        const known = untracked(titles);
        const ids = [
          ...new Set(next.orders.flatMap((o) => o.items.flatMap((i) => i.title_id ?? []))),
        ].filter((title) => !known.has(title));
        for (let at = 0; at < ids.length; at += 100) {
          const model = await hydrate(ids.slice(at, at + 100));
          if (!valid()) return;
          titles.update((old) => {
            const all = new Map(old);
            for (const t of model.titlesOn("results")) {
              if (t.kind === "movie" || t.kind === "tv" || t.kind === "anime") all.set(t.id, t);
            }
            return all;
          });
        }
      } catch {
        // Without orders, the filtered library still shows the collection.
        if (valid()) ready.set(true);
      }
    };
    // The request writes signals, which an effect must not do while it runs.
    queueMicrotask(() => void read());
    return () => {
      gone = true;
    };
  });
  return { answer, ready, titles };
}

export function CollectionPage(p: { id: string; name: string; other: () => JSX.Element }) {
  const state = useOrders(p.id);
  const ordered = computed(() => !!state.answer()?.orders.length);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {ordered()
        ? <WatchOrder id={p.id} name={p.name} state={state} />
        : state.ready()
        ? p.other()
        : null}
    </View>
  );
}

function WatchOrder(p: { id: string; name: string; state: ReturnType<typeof useOrders> }) {
  const page = untracked(current);
  const orders = () => p.state.answer()!.orders;
  const order = computed(() => orders().find((o) => o.name === chosenOrder(p.id)) ?? orders()[0]);
  const several = computed(() => orders().length > 1);
  const items = () => order().items;
  const here = computed(() => items().filter((i) => i.item_id));
  const titleOf = (item: OrderItem) =>
    item.title_id ? p.state.titles().get(item.title_id) : undefined;
  const next = computed(() => here().find((i) => !finished(i) && i.play_id && titleOf(i)));
  const facts = () => {
    const watched = here().filter(finished).length;
    return [
      here().length < items().length
        ? here().length + " of " + items().length + " in your library"
        : items().length + (items().length === 1 ? " title" : " titles"),
      here().length && watched === here().length ? "all watched" : watched + " watched",
    ].join("  ·  ");
  };
  const play = (item: OrderItem) => {
    const title = untracked(() => titleOf(item));
    if (!title || !item.play_id) return;
    playRoot(
      title,
      item.play_id,
      title.kind === "movie" ? "resume" : "episode",
      undefined,
      undefined,
      { kind: "collection", id: untracked(order).id },
    );
  };
  const columns = () => (compact() ? 2 : Math.max(3, Math.round(mainWidth() / 205)));
  const tile = () => tileWidth(mainWidth() - inset() * 2, columns());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 6, gap: 14 }}>
        <View style={{ gap: 6 }}>
          <Path
            parts={[sectionPart(page.tab), sectionPart(page.tab, "Collections")]}
            accent={ink.accent}
          />
          <Text
            role="header"
            style={[compact() ? text.page : text.display, { fontSize: compact() ? 28 : 40 }]}
          >
            {p.state.answer()!.name || p.name}
          </Text>
          <Text testID="order-facts" style={[text.meta, { fontSize: 14 }]}>{facts()}</Text>
        </View>
        <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
          {next()
            ? (
              <Button
                id="order-play"
                primary
                icon="play"
                label={(next()!.watched ? "Continue " : "Play ") + next()!.title}
                press={() => play(next()!)}
              />
            )
            : null}
          {several()
            ? (
              <Pick
                id="order-pick"
                label="Order"
                value={order().name}
                items={orders().map((o) => ({ id: o.name, label: o.name }))}
                choose={(name) => chooseOrder(p.id, name)}
              />
            )
            : null}
        </View>
        {order().description
          ? (
            <Text style={[text.body, { maxWidth: 680, color: ink.secondary }]}>
              {order().description}
            </Text>
          )
          : null}
      </View>
      <List
        testID="order"
        each={items()}
        keyExtractor={(item, i) => i + ":" + item.title}
        numColumns={columns()}
        estimatedItemSize={tile() * 1.5}
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{
          paddingHorizontal: inset(),
          paddingTop: 18,
          paddingBottom: 46,
          columnGap: gap(),
          rowGap: 26,
        }}
        contentOffset={{ y: page.offsets.order ?? 0 }}
        onScroll={(e) => {
          page.offsets.order = e.offset.y;
        }}
      >
        {(item, index) => {
          const missing = computed(() => !item().item_id);
          return (
            <View>
              {missing() ? <Gap item={item()} number={index() + 1} /> : (
                <Entry
                  item={item()}
                  title={titleOf(item())}
                  number={index() + 1}
                  play={() => play(item())}
                />
              )}
            </View>
          );
        }}
      </List>
    </View>
  );
}

/** A title of the library. Its art and its buttons follow once its record is here. */
function Entry(
  p: { item: OrderItem; title?: ScreenTitle; number: number; play: () => void },
) {
  const whole = () => p.item.kind !== "season";
  const open = () => {
    if (!p.title) return;
    if (p.item.kind !== "season") return openTitle(p.title);
    const number = Number(/(\d+)\s*$/.exec(p.item.title)?.[1] ?? 0);
    openSeason({
      ...(p.title as Series),
      seasons: [{ id: p.item.item_id!, number, episodes: [] }],
    }, 0);
  };
  // A season here can be only some of its episodes, so it has Play but no mark.
  const preview = (): Preview =>
    p.title && whole() ? { ...titlePreview(p.title), play: p.play } : {
      id: p.item.item_id!,
      name: p.item.title,
      backdrop: p.title?.backdrop,
      play: p.title && p.item.play_id ? p.play : undefined,
      watched: finished(p.item),
      lists: false,
    };
  const progress = () =>
    p.item.watched && !finished(p.item) ? p.item.watched / p.item.parts : undefined;
  // The season moves below the show, where a long name cannot push it out.
  const parts = () =>
    /^(.+): (Season \d+|Specials)$/.exec(p.item.kind === "season" ? p.item.title : "");
  const subtitle = () =>
    [
      parts()?.[2] ?? p.item.year,
      episodes(p.item, true),
      progress() && p.item.watched + " of " + p.item.parts,
    ].filter(Boolean).join("  ·  ");
  return (
    <Card
      id={"order-" + p.number}
      title={parts()?.[1] ?? p.item.title}
      subtitle={subtitle()}
      label={p.number + ", " + p.item.title + (episodes(p.item) && ", " + episodes(p.item)) +
        (finished(p.item) ? ", watched" : "")}
      src={p.item.poster ?? p.title?.poster}
      badge={String(p.number)}
      watched={finished(p.item)}
      progress={progress()}
      preview={preview()}
      press={open}
    />
  );
}

/** A title that no library has, at its place in the order. */
function Gap(p: { item: OrderItem; number: number }) {
  const detail = () => [p.item.year, episodes(p.item)].filter(Boolean).join("  ·  ");
  return (
    <View
      testID={"order-" + p.number}
      accessible
      accessibilityLabel={p.number + ", " + p.item.title + ", not in your library"}
      style={{
        aspectRatio: 2 / 3,
        borderRadius: radius.art,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: ink.rule,
        padding: 11,
        justifyContent: "space-between",
      }}
    >
      <Text style={[text.mono, { color: ink.muted, fontSize: 9.5 }]}>{p.number}</Text>
      <View style={{ gap: 3 }}>
        <Text style={[text.title, { fontSize: 14, numberOfLines: 3, color: ink.secondary }]}>
          {p.item.title}
        </Text>
        <Text style={[text.meta, { fontSize: 12, numberOfLines: 1 }]}>{detail()}</Text>
        <Text style={[text.meta, { fontSize: 12 }]}>Not in your library</Text>
      </View>
    </View>
  );
}
