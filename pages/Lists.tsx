// Named lists ("My lists"): overview, list detail page with virtualized grid
// and load-more, create/rename form modal, add-to-list menu button, and the
// compact links shown on My list and Profile.
import { batch, cleanup, computed, effect, List, Scroll, signal, Text, untracked, View } from "nsh";
import { MenuButton, type MenuButtonItem } from "nsh/base";
import { caption, cover } from "../library";
import { ApiError, fixtures } from "../api/client";
import type { BrowseQuery } from "../api/catalog";
import { type Rows, useBrowseList } from "../api/browseList";
import {
  createList,
  deleteList,
  ensureLists,
  findList,
  fixtureNameProblem,
  type ListResult,
  listsSection,
  listsStatus,
  type NamedList,
  namedLists,
  pinList,
  refreshLists,
  removeFromList,
  renameList,
  sampleSavedRows,
  savedChoices,
  savedName,
  type SavedRow,
  toggleListItem,
  useListDirectory,
} from "../api/lists";
import type { Title } from "../model";
import { SeasonTile } from "./Sections";
import {
  compactGrid,
  current,
  isWatched,
  markWatched,
  nextItem,
  openSection,
  openTitle,
  playVideo,
  resumeAt,
  saved,
  selectFilter,
} from "../store";
import {
  center,
  columns,
  compact,
  gap,
  ink,
  inset,
  radius,
  ring,
  row,
  tileWidth,
  type,
  width,
} from "../theme";
import {
  Action,
  Actions,
  Card,
  Divider,
  MoreActions,
  NameField,
  TitleCard,
} from "../components/Cards";
import { Button, Circle, Empty, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { FilterBar, Page, scrollGuard } from "../components/Layout";
import { ListEnd } from "../components/BrowseControls";
import { Modal } from "../components/Modal";
import { confirmation, Notice } from "./admin/parts";
import { Group, Value } from "./settings/controls";
import { BrowseLoadState } from "../components/BrowseLoadState";
import { AudiobookCard } from "./Podcasts";

const plural = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");

const groups = ["All", "Movies", "TV", "Anime", "Music", "Books", "Audiobooks", "Podcasts"];
const groupsByKind: Record<Title["kind"], string> = {
  movie: "Movies",
  tv: "TV",
  anime: "Anime",
  artist: "Music",
  book: "Books",
  podcast: "Podcasts",
};
const sorts = [
  { id: "manual", label: "List order" },
  { id: "added", label: "Recently added" },
  { id: "newest", label: "Year, newest" },
  { id: "oldest", label: "Year, oldest" },
  { id: "title", label: "Title A–Z" },
  { id: "rating", label: "Rating" },
];
const imdb = (
  t: Title,
) => ("ratings" in t ? (t.ratings?.find((r) => r.source === "IMDb")?.value ?? 0) : 0);
const newest = (title: Title) =>
  "year" in title ? title.year : title.kind === "artist" ? (title.albums[0]?.year ?? 0) : 0;

/** A refusal in words, for the confirmation dialog to show as it is. */
const refusal = (text: string) =>
  Object.assign(new ApiError("server", 0, "server"), { message: text });

/** The members a history entry last showed, so Back reads the rows again after an edit elsewhere. */
const seenItems = new WeakMap<object, string>();
const savedDestinations = new WeakMap<object, BrowseQuery>();

/** Opens a list, "" for My list, or ":overview" for all of them. */
export function openList(id = "", destination?: BrowseQuery) {
  const origin = current();
  const scope = origin.browse?.library_id ?? origin.libraryScope;
  batch(() => {
    openSection("My list", id);
    const page = current();
    page.libraryScope = typeof destination?.library_id === "string"
      ? destination.library_id
      : scope;
    if (destination) savedDestinations.set(page, destination);
  });
}

/** Shared form modal for creating or renaming a named list. */
export function ListFormModal(p: {
  title: string;
  initial?: string;
  excludeId?: string;
  submitLabel: string;
  close: () => void;
  onSubmit: (name: string) => Promise<ListResult>;
}) {
  const name = signal(p.initial ?? "");
  const checked = signal(false);
  const busy = signal(false);
  const serverError = signal("");
  const validation = computed(() => fixtureNameProblem(name(), p.excludeId));
  // An unconfirmed save is sent again unchanged while the name stays the same.
  let unsure: { name: string; again: () => Promise<ListResult> } | undefined;

  async function submit() {
    if (untracked(busy)) return;
    checked.set(true);
    serverError.set("");
    if (untracked(validation)) return;
    busy.set(true);
    try {
      const typed = untracked(name);
      const result = unsure?.name === typed ? await unsure.again() : await p.onSubmit(typed);
      unsure = result.again ? { name: typed, again: result.again } : undefined;
      if (result.ok) p.close();
      else serverError.set(result.error || "Could not save the list.");
    } finally {
      busy.set(false);
    }
  }

  return (
    <Modal
      form
      label={p.title}
      title={p.title}
      eyebrow="My lists"
      closeId="close-list-form"
      close={p.close}
      width={460}
    >
      <View style={{ gap: 16 }}>
        <NameField
          id="list-name-input"
          label="List name"
          value={name}
          change={(v) => {
            name.set(v);
            if (serverError()) serverError.set("");
          }}
          placeholder="Weekend movies"
          error={() => serverError() || (checked() ? validation() : "")}
          hint="1 to 80 characters, unique among your lists."
          errorId="list-form-error"
          disabled={busy}
          submit={() => void submit()}
        />
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button id="list-form-cancel" quiet label="Cancel" press={p.close} disabled={busy()} />
          <Button
            id="list-form-save"
            primary
            label={busy() ? "Saving…" : p.submitLabel}
            disabled={busy()}
            press={() => void submit()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** MenuButton beside Save on a title page to toggle membership in named lists. */
export function AddToListButton(p: { titleId: string; titleName: string }) {
  void ensureLists();
  const creating = signal(false);
  const count = computed(() => namedLists().filter((l) => l.items.includes(p.titleId)).length);
  const items = computed<MenuButtonItem[]>(() => [
    ...namedLists().filter((l) => !l.rules).map((l) => ({
      id: "list:" + l.id,
      label: l.name,
      checked: l.items.includes(p.titleId),
    })),
    { id: "new-list", label: "New list…" },
  ]);
  const label = () =>
    count() === 0 ? "Add to list" : count() === 1 ? "In 1 list" : "In " + count() + " lists";

  return (
    <>
      <MenuButton
        testID="add-to-list"
        accessibilityLabel={count() === 0
          ? "Add " + p.titleName + " to a list"
          : p.titleName + " is in " + plural(count(), "list")}
        items={items()}
        onSelect={(e) => {
          if (e.id === "new-list") creating.set(true);
          else if (e.id.startsWith("list:")) {
            void toggleListItem(
              e.id.slice(5),
              p.titleId,
              p.titleName,
            );
          }
        }}
        focusVisibleStyle={ring()}
        hoverStyle={{ backgroundColor: ink.raised }}
        style={[
          row,
          center,
          {
            gap: 8,
            minHeight: 40,
            paddingHorizontal: 14,
            borderRadius: radius.button,
            backgroundColor: count() > 0 ? ink.selected : ink.glass,
          },
        ]}
      >
        <Icon
          name={count() > 0 ? "bookmark" : "plus"}
          size={16}
          color={count() > 0 ? ink.accent : ink.text}
        />
        <Text style={[type.label, { fontSize: 13.5, color: count() > 0 ? ink.accent : ink.text }]}>
          {label()}
        </Text>
        <Icon name="sort" size={13} color={count() > 0 ? ink.accent : ink.muted} />
      </MenuButton>
      {creating()
        ? (
          <ListFormModal
            title="New list"
            submitLabel="Create list"
            close={() => creating.set(false)}
            onSubmit={(name) => createList(name, [p.titleId], p.titleName)}
          />
        )
        : null}
    </>
  );
}

/** The menu entries that only a server list has: its rules, and its row on Home. */
function ListActions(p: { list: NamedList }) {
  return (
    <>
      {p.list.rules
        ? (
          <Action
            icon="filters"
            label="Edit rules"
            run={() => openList("smart:" + p.list.id)}
          />
        )
        : null}
      {fixtures() ? null : (
        <Action
          icon="home"
          label={p.list.pinned == null ? "Show on Home" : "Take off Home"}
          run={() => void pinList(p.list, p.list.pinned == null)}
        />
      )}
    </>
  );
}

/** Overview grid of the default "My list" and every named list. */
export function ListsOverview() {
  void ensureLists();
  const creating = signal(false);
  const renaming = signal<NamedList | null>(null);
  const ask = confirmation();

  const page = untracked(current);
  const cards = useListDirectory(saved, page.libraryScope, page);
  const savedLabel = () => cards.savedCount() == null ? "" : plural(cards.savedCount()!, "title");
  const count = computed(() => columns(width() - inset() * 2, compact() ? 156 : 196));
  const size = computed(() => tileWidth(width() - inset() * 2, count()));
  const totalLists = cards.count;

  const confirmDelete = (list: NamedList): void =>
    ask.ask({
      title: "Delete “" + list.name + "”",
      text: "Delete the list “" +
        list.name +
        "” (" +
        plural(list.count, "title") +
        ")? The titles stay in your library.",
      action: "Delete list",
      run: async () => {
        const res = await deleteList(list.id);
        if (res.ok) return;
        // After another device's change, the question names the list as it is now.
        const now = untracked(() => findList(list.id));
        if (now) confirmDelete(now);
        throw refusal(res.error || "Could not delete the list.");
      },
    });

  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 46, gap: 22 }}>
        <View style={[row, { gap: 16, alignItems: "flex-end", flexWrap: "wrap" }]}>
          <View style={{ gap: 6, flex: 1, minWidth: 200 }}>
            <Text style={[type.mono, { color: ink.accent }]}>{"PROFILE  ·  MY LISTS"}</Text>
            <Text
              role="header"
              style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}
            >
              My lists
            </Text>
            <Text style={type.mono}>
              {totalLists() == null ? "" : totalLists() + (totalLists() === 1 ? " LIST" : " LISTS")}
            </Text>
          </View>
          {fixtures() ? null : (
            <Button
              id="new-smart-list"
              icon="filters"
              label="New smart list"
              press={() => openList("smart:")}
            />
          )}
          <Button
            id="new-list"
            primary
            icon="plus"
            label="New list"
            press={() => creating.set(true)}
          />
        </View>

        {listsStatus().error
          ? (
            <Notice
              id="lists-error"
              tone="poor"
              text={"Could not load your lists. " + listsStatus().error}
              action={
                <Button
                  small
                  id="lists-retry"
                  icon="restart"
                  label="Retry"
                  press={() => void refreshLists()}
                />
              }
            />
          )
          : !fixtures() && !listsStatus().loaded
          ? (
            <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
              LOADING LISTS…
            </Text>
          )
          : null}

        {cards.directory.problem()
          ? (
            <Notice
              tone="poor"
              text={cards.directory.problem()}
              action={<Button small label="Retry" press={cards.directory.retry} />}
            />
          )
          : null}
        {listsStatus().loaded && !namedLists().length
          ? (
            <Text testID="lists-hint" style={type.body}>
              Make a list with New list. To add a movie or show, right-click it and choose Add to
              list.
            </Text>
          )
          : null}
        <View
          testID="lists-grid"
          style={[row, {
            flexWrap: "wrap",
            columnGap: gap(),
            rowGap: 24,
            alignItems: "flex-start",
          }]}
        >
          <View style={{ width: size(), gap: 2 }}>
            <Card
              id="list-card-saved"
              title="My list"
              subtitle={savedLabel() ? "Default  ·  " + savedLabel() : "Default"}
              label={"My list, default list, " + savedLabel()}
              shape="square"
              src={cards.art()}
              icon="bookmark"
              press={() => openList("", cards.destination())}
            />
          </View>

          <Each of={cards.lists()} key={(l) => l.id}>
            {(l) => (
              <View style={{ width: size(), gap: 2 }}>
                <Actions
                  trigger={
                    <Card
                      id={"list-card-" + l().id}
                      title={l().name}
                      subtitle={[
                        l().rules ? "Smart" : "",
                        l().count === 0 ? "Empty" : plural(l().count, "title"),
                        l().pinned == null ? "" : "On Home",
                      ].filter(Boolean).join("  ·  ")}
                      label={l().name + ", " + plural(l().count, "title")}
                      shape="square"
                      src={cards.art(l())}
                      icon="queue"
                      press={() => openList(l().id, cards.destination(l().id))}
                    />
                  }
                >
                  <Action
                    icon="info"
                    label="Open"
                    run={() => openList(l().id, cards.destination(l().id))}
                  />
                  <ListActions list={l()} />
                  <Divider />
                  <Action icon="settings" label="Rename…" run={() => renaming.set(l())} />
                  <Action icon="close" label="Delete…" run={() => confirmDelete(l())} />
                </Actions>
                <View style={[row, { justifyContent: "flex-end", minHeight: 44 }]}>
                  <MoreActions id={"list-more-" + l().id} label={"Actions for " + l().name}>
                    <Action
                      icon="info"
                      label="Open"
                      run={() => openList(l().id, cards.destination(l().id))}
                    />
                    <ListActions list={l()} />
                    <Divider />
                    <Action icon="settings" label="Rename…" run={() => renaming.set(l())} />
                    <Action icon="close" label="Delete…" run={() => confirmDelete(l())} />
                  </MoreActions>
                </View>
              </View>
            )}
          </Each>
        </View>
        {!fixtures() && cards.directory.first() && !cards.directory.done()
          ? (
            cards.directory.failed() ? <ListEnd state={cards.directory} /> : (
              <Button
                label="More lists"
                press={cards.directory.loadMore}
                disabled={cards.directory.more()}
              />
            )
          )
          : null}
      </View>

      {creating()
        ? (
          <ListFormModal
            title="New list"
            submitLabel="Create list"
            close={() => creating.set(false)}
            onSubmit={(name) => createList(name)}
          />
        )
        : null}
      {renaming()
        ? (
          <ListFormModal
            title="Rename list"
            initial={renaming()!.name}
            excludeId={renaming()!.id}
            submitLabel="Save"
            close={() => renaming.set(null)}
            onSubmit={(name) => renameList(renaming()!.id, name)}
          />
        )
        : null}
      {ask.view()}
    </Page>
  );
}

function ListTitleTile(p: { listId: string; listName: string; item: Title; badge?: boolean }) {
  const screen = () =>
    p.item.kind === "movie" || p.item.kind === "tv" || p.item.kind === "anime" ? p.item : undefined;
  const next = () => nextItem(screen()!);
  const started = () => resumeAt(next()) > 0;
  const remove = () => void removeFromList(p.listId, p.item.id, p.item.title);
  return (
    <View style={{ gap: 4 }}>
      <Actions
        trigger={
          <Card
            id={"result-" + p.item.id}
            title={p.item.title}
            subtitle={caption(p.item)}
            shape="square"
            saved={saved().includes(p.item.id)}
            watched={!!screen() && isWatched(screen()!)}
            src={cover(p.item)}
            icon={p.item.kind === "artist" ? "user" : p.item.kind}
            badge={p.badge && "files" in p.item ? p.item.files?.[0]?.resolution : undefined}
            press={() => openTitle(p.item)}
          />
        }
      >
        {screen()
          ? (
            <>
              <Action
                icon="play"
                label={started() ? "Resume" : "Play"}
                run={() => playVideo(screen()!)}
              />
              {started()
                ? (
                  <Action
                    icon="restart"
                    label="Play from start"
                    run={() => playVideo(screen()!, next(), true)}
                  />
                )
                : null}
              <Divider />
            </>
          )
          : null}
        <Action icon="info" label="Open" run={() => openTitle(p.item)} />
        {screen()
          ? (
            <Action
              icon="check"
              label={isWatched(screen()!) ? "Mark as unwatched" : "Mark as watched"}
              run={() => markWatched(screen()!, !isWatched(screen()!))}
            />
          )
          : null}
        <Divider />
        <Action icon="close" label="Remove from list" run={remove} />
      </Actions>
      <Tap
        id={"remove-item-" + p.item.id}
        label={"Remove " + p.item.title + " from " + p.listName}
        press={remove}
        style={[
          row,
          center,
          {
            gap: 6,
            minHeight: 36,
            paddingHorizontal: 10,
            borderRadius: radius.button,
            alignSelf: "flex-start",
          },
        ]}
      >
        <Icon name="close" size={13} color={ink.muted} />
        <Text style={[type.meta, { fontSize: 12 }]}>Remove</Text>
      </Tap>
    </View>
  );
}

function SavedTile(p: { row: SavedRow; list?: NamedList; posters?: boolean }) {
  const remove = () => {
    if (p.list) void removeFromList(p.list.id, p.row.id, savedName(p.row));
  };
  // A new copy of the row keeps its tile.
  const kind = computed(() => p.row.kind);
  const listed = computed(() => !!p.list);
  const title = () => (p.row as Extract<SavedRow, { kind: "title" }>).title;
  return (
    <>
      {kind() === "title"
        ? (
          listed()
            ? <ListTitleTile listId={p.list!.id} listName={p.list!.name} item={title()} badge />
            : <TitleCard item={title()} prefix="result" uniform={!p.posters} badge />
        )
        : (
          <View style={{ gap: 4 }}>
            {kind() === "audiobook"
              ? (
                <AudiobookCard
                  book={(p.row as Extract<SavedRow, { kind: "audiobook" }>).book}
                  prefix="result"
                />
              )
              : (
                <SeasonTile
                  id={"result-" + p.row.id}
                  item={p.row as Extract<SavedRow, { kind: "season" | "episode" }>}
                />
              )}
            {listed()
              ? (
                <Button
                  small
                  quiet
                  icon="close"
                  label="Remove"
                  id={"remove-item-" + p.row.id}
                  press={remove}
                />
              )
              : null}
          </View>
        )}
    </>
  );
}

/** A saved page uses the same ordered grid for books, listening and video. */
export function SavedPage(p: { listKey?: string }) {
  void ensureLists();
  const page = untracked(current);
  const key = p.listKey;
  const local = untracked(fixtures);
  const all = local ? "All" : "all";
  const scope = page.browse?.library_id ?? page.libraryScope;
  const link = savedDestinations.get(page);
  const preference = savedChoices(key, scope);
  const restored = seenItems.has(page);
  const filter = signal(
    (restored ? page.filter : page.browse?.group) || preference.previous?.group ||
      String(link?.group ?? all),
  );
  const sort = signal(
    (restored ? page.sort : page.browse?.sort) || preference.previous?.sort ||
      String(link?.sort ?? (key ? "manual" : "newest")),
  );
  page.filter = untracked(filter);
  page.sort = untracked(sort);
  const renaming = signal(false);
  const ask = confirmation();
  const list = computed(() => key ? findList(key) : undefined);
  const ids = computed(() => key ? list()?.items : saved());
  const destination = signal<BrowseQuery>(link ?? { library_id: scope });
  // Rules pick the titles of a smart list. What kind a list is comes with the lists.
  const known = computed(() => listsStatus().loaded || local);
  const smart = computed(() => !!list()?.rules);
  const server = useBrowseList<SavedRow>({
    query: () =>
      smart() ? { view: "smart", list: key, limit: 60 } : key && !known() ? undefined : ({
        ...destination(),
        view: "saved",
        list: key,
        group: filter(),
        sort: sort(),
        limit: 60,
      }),
    pick: (model) => {
      const shelves = model.page?.saved?.sections.flatMap(({ shelf }) => shelf ?? []) ??
        ["results"];
      return shelves.flatMap((shelf) =>
        model.homeItemsOn(shelf)
          .filter((row): row is SavedRow => row.kind !== "album")
      );
    },
    key: (row) => row.id,
    place: page,
  });
  const layout = computed(() => server.first()?.page?.saved);
  const options = () =>
    local
      ? groups.map((group) => ({ id: group, title: group }))
      : (layout()?.filters ?? []).map((g) => ({ id: g.id!, title: g.title + " · " + g.total }));
  const choices = () =>
    local ? sorts.filter((s) => key || s.id !== "manual") : layout()?.sorts ?? [];
  const selectedSort = () => choices().find((o) => o.id === sort())?.label ?? "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  effect(() => {
    if (key) listsSection.revision();
    const members = ids()?.join("\n");
    if (members == null || (key && listsSection.busy())) return;
    const seen = seenItems.get(page);
    if (!local && seen !== undefined && seen !== members) {
      if (!server.first()) return;
      clearTimeout(timer);
      if (key) server.reload();
      else timer = setTimeout(server.reload, 450);
    }
    seenItems.set(page, members);
  });
  const result = computed((): readonly SavedRow[] | Rows<SavedRow> => {
    if (!local) {
      const rows = server.rows();
      // Keep an optimistic removal hidden until the profile operation settles.
      if (!key || !list() || smart()) return rows;
      const visible = new Set(list()!.items);
      return rows.slice().filter((t) => visible.has(t.id));
    }
    const matches = sampleSavedRows(ids() ?? []).filter((row) =>
      filter() === all ||
      (row.kind === "title"
          ? groupsByKind[row.title.kind]
          : row.kind === "audiobook"
          ? "Audiobooks"
          : groupsByKind[row.series.kind]) === filter()
    );
    const title = (t: SavedRow) => savedName(t);
    const year = (t: SavedRow) =>
      t.kind === "title"
        ? newest(t.title)
        : t.kind === "audiobook"
        ? t.book.year ?? 0
        : newest(t.series);
    const rating = (t: SavedRow) => t.kind === "title" ? imdb(t.title) : 0;
    switch (sort()) {
      case "title":
        return matches.sort((a, b) => title(a).localeCompare(title(b)));
      case "oldest":
        return matches.sort((a, b) => year(a) - year(b));
      case "newest":
        return matches.sort((a, b) => year(b) - year(a));
      case "rating":
        return matches.sort((a, b) => rating(b) - rating(a));
      case "added":
        return matches.reverse();
      default:
        return matches;
    }
  });

  const count = computed(() =>
    columns(width() - inset() * 2, compactGrid() ? 119 : compact() ? 136 : 164)
  );
  const size = computed(() => tileWidth(width() - inset() * 2, count()));
  const tally = () => local ? result().length : server.first()?.page?.total;
  const empty = computed(() => local ? (ids()?.length ? "no_matches" : "empty") : layout()?.empty);
  // The rows stay mounted, at their place, while a refresh brings new copies.
  const waiting = computed(() => !fixtures() && !server.ready());
  const filled = computed(() => result().length > 0);
  const missing = computed(() => !!key && !list());
  const savedTotal = () =>
    local ? saved().length : layout()?.filters.find((g) => g.id === "all")?.total;

  function choose(v: string) {
    if (v === untracked(filter)) return;
    const next = layout()?.filters.find((g) => g.id === v)?.more ?? untracked(destination);
    preference.save(v, untracked(sort));
    batch(() => {
      selectFilter(v, all, true);
      const target = untracked(current);
      savedDestinations.set(target, next);
      const members = seenItems.get(page);
      if (members !== undefined) seenItems.set(target, members);
    });
  }

  const confirmDelete = (): void => {
    const l = untracked(list);
    if (!l) return;
    ask.ask({
      title: "Delete “" + l.name + "”",
      text: "Delete the list “" +
        l.name +
        "” (" +
        plural(l.count, "title") +
        ")? The titles stay in your library.",
      action: "Delete list",
      run: async () => {
        const res = await deleteList(l.id);
        if (res.ok) return openList(":overview");
        // After another device's change, the question names the list as it is now.
        if (untracked(list)) confirmDelete();
        throw refusal(res.error || "Could not delete the list.");
      },
    });
  };

  const backLink = (
    <Tap
      id="all-lists"
      label="All lists"
      press={() => openList(":overview")}
      style={[
        row,
        {
          gap: 5,
          alignSelf: "flex-start",
          marginLeft: -8,
          paddingHorizontal: 8,
          minHeight: 36,
          borderRadius: radius.button,
        },
      ]}
    >
      <Icon name="left" size={14} color={ink.accent} />
      <Text style={[type.mono, { color: ink.accent }]}>MY LISTS</Text>
    </Tap>
  );

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {missing() && listsStatus().error
        ? (
          <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 16 }}>
            {backLink}
            <Notice
              id="lists-error"
              tone="poor"
              text={"Could not load this list. " + listsStatus().error}
              action={
                <Button
                  small
                  id="lists-retry"
                  icon="restart"
                  label="Retry"
                  press={() => void refreshLists()}
                />
              }
            />
          </View>
        )
        : missing() && !known()
        ? (
          <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 16 }}>
            {backLink}
            <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
              LOADING LIST…
            </Text>
          </View>
        )
        : missing()
        ? (
          <View style={{ flex: 1, paddingHorizontal: inset(), paddingTop: 26 }}>
            {backLink}
            <Empty
              title="List not found"
              text="This list was deleted or is no longer available."
              action="View all lists"
              press={() => openList(":overview")}
            />
          </View>
        )
        : (
          <>
            <View style={{ paddingHorizontal: inset(), paddingTop: 22, gap: 14 }}>
              <View style={{ gap: 6 }}>
                {key
                  ? backLink
                  : <Text style={[type.mono, { color: ink.accent }]}>{"PROFILE  ·  MY LIST"}</Text>}
                <Text
                  role="header"
                  style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}
                >
                  {list()?.name ?? layout()?.title ?? "My list"}
                </Text>
                {!key ? <MyListsStrip count={savedTotal()} scope={scope} /> : null}
              </View>
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Text style={[type.mono, compact() ? { width: "100%" } : { flex: 1 }]}>
                  {tally() == null ? "" : tally() + (tally() === 1 ? " TITLE" : " TITLES")}
                </Text>
                {choices().length
                  ? (
                    <MenuButton
                      accessibilityLabel={"Sort by " + selectedSort()}
                      testID="sort"
                      items={choices().map((o) => ({ ...o, checked: o.id === sort() }))}
                      onSelect={(e) => {
                        if (page.sort !== e.id) {
                          page.offsets.results = 0;
                          page.focus = undefined;
                        }
                        page.sort = e.id;
                        preference.save(filter(), e.id);
                        sort.set(e.id);
                      }}
                      focusVisibleStyle={ring()}
                      style={[
                        row,
                        {
                          gap: 8,
                          minHeight: 44,
                          paddingHorizontal: 14,
                          borderRadius: radius.button,
                          backgroundColor: ink.glass,
                        },
                      ]}
                    >
                      <Icon name="sort" size={15} color={ink.secondary} />
                      <Text style={[type.mono, { color: ink.text }]}>
                        {selectedSort().toUpperCase()}
                      </Text>
                    </MenuButton>
                  )
                  : null}
                <Circle
                  id="density"
                  label={compactGrid() ? "Larger posters" : "Smaller posters"}
                  icon="grid"
                  size={17}
                  selected={compactGrid()}
                  press={() => compactGrid.update((v) => !v)}
                />
                {key
                  ? (
                    <>
                      {smart()
                        ? (
                          <Button
                            small
                            id="edit-rules"
                            icon="filters"
                            label="Edit rules"
                            press={() => openList("smart:" + key)}
                          />
                        )
                        : null}
                      {local || !list() ? null : (
                        <Button
                          small
                          id="pin-list"
                          icon="home"
                          label={list()!.pinned == null ? "Show on Home" : "Take off Home"}
                          press={() => void pinList(list()!, list()!.pinned == null)}
                        />
                      )}
                      <Button
                        small
                        id="rename-list"
                        icon="settings"
                        label="Rename"
                        press={() => renaming.set(true)}
                      />
                      <Button
                        small
                        id="delete-list"
                        icon="close"
                        label="Delete"
                        press={confirmDelete}
                      />
                    </>
                  )
                  : null}
              </View>
              <View style={{ marginHorizontal: -5 }}>
                <FilterBar
                  items={options().map((g) => g.title)}
                  keys={options().map((g) => g.id)}
                  active={filter()}
                  choose={choose}
                />
              </View>
            </View>

            {waiting()
              ? (
                <BrowseLoadState
                  state={server}
                  kind="grid"
                  columns={count()}
                  tileWidth={size()}
                  square
                />
              )
              : filled()
              ? (
                <List
                  testID="results"
                  each={result()}
                  keyExtractor={(t) => t.id}
                  numColumns={count()}
                  style={{ flex: 1, minHeight: 0 }}
                  estimatedItemSize={smart() ? size() * 1.5 : size() + (key ? 40 : 0)}
                  contentStyle={{
                    paddingHorizontal: inset(),
                    paddingTop: 21,
                    paddingBottom: 46,
                    columnGap: gap(),
                    rowGap: 22,
                  }}
                  contentOffset={{ y: page.offsets.results ?? 0 }}
                  onScroll={(e) => {
                    page.offsets.results = e.offset.y;
                  }}
                  onLoadMore={server.loadMore}
                  footer={<ListEnd state={server} />}
                >
                  {(item) => (
                    <SavedTile row={item()} list={smart() ? undefined : list()} posters={smart()} />
                  )}
                </List>
              )
              : empty() === "no_grants"
              ? (
                <Empty
                  title="No libraries available"
                  text="Ask the server owner for library access."
                  action="Try again"
                  press={server.reload}
                />
              )
              : empty() === "no_matches"
              ? (
                <Empty
                  title="No matching titles"
                  text="Switch back to All to see the rest of this list."
                  action="Show all"
                  press={() => choose(all)}
                />
              )
              : (
                <Empty
                  title={smart()
                    ? "Nothing matches now"
                    : key
                    ? "This list is empty"
                    : "Your list is empty"}
                  text={smart()
                    ? "Titles appear here as soon as they match the rules."
                    : "Save movies, shows, music, books, or audiobooks from their page to find them here."}
                  action="Browse movies"
                  press={() => openSection("Movies")}
                />
              )}
          </>
        )}

      {renaming() && list()
        ? (
          <ListFormModal
            title="Rename list"
            initial={list()!.name}
            excludeId={list()!.id}
            submitLabel="Save"
            close={() => renaming.set(false)}
            onSubmit={(name) => renameList(list()!.id, name)}
          />
        )
        : null}
      {ask.view()}
    </View>
  );
}

/** Compact strip of named lists rendered in the default "My list" header. */
export function MyListsStrip(p: { count?: number; scope?: string }) {
  void ensureLists();
  const cards = useListDirectory(saved, p.scope, undefined, 12);
  const creating = signal(false);
  return (
    <View style={{ marginHorizontal: -inset() }}>
      <Scroll
        {...scrollGuard()}
        horizontal
        scrollbar={false}
        contentStyle={{
          flexDirection: "row",
          gap: 8,
          paddingHorizontal: inset(),
          alignItems: "center",
        }}
      >
        <Tap
          id="list-chip-saved"
          label={p.count == null ? "My list" : "My list, " + plural(p.count, "title")}
          selected
          press={() => {}}
          style={[
            row,
            center,
            {
              gap: 7,
              minHeight: 38,
              paddingHorizontal: 14,
              borderRadius: radius.round,
              backgroundColor: ink.selected,
            },
          ]}
        >
          <Icon name="bookmark" size={14} color={ink.accent} />
          <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>My list</Text>
          <Text style={[type.meta, { fontSize: 12, color: ink.accent }]}>
            {p.count == null ? "" : String(p.count)}
          </Text>
        </Tap>
        <Each of={cards.lists()} key={(l) => l.id}>
          {(l) => (
            <Tap
              id={"list-chip-" + l().id}
              label={l().name + ", " + plural(l().count, "title")}
              press={() => openList(l().id, cards.destination(l().id))}
              style={[
                row,
                center,
                {
                  gap: 7,
                  minHeight: 38,
                  paddingHorizontal: 14,
                  borderRadius: radius.round,
                  backgroundColor: ink.surface,
                },
              ]}
            >
              <Text style={[type.label, { fontSize: 13 }]}>{l().name}</Text>
              <Text style={[type.meta, { fontSize: 12 }]}>{String(l().count)}</Text>
            </Tap>
          )}
        </Each>
        <Tap
          id="all-lists"
          label="All lists"
          press={() => openList(":overview")}
          style={[
            row,
            center,
            {
              gap: 6,
              minHeight: 38,
              paddingHorizontal: 14,
              borderRadius: radius.round,
              backgroundColor: ink.glass,
            },
          ]}
        >
          <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>All lists</Text>
          <Icon name="right" size={13} color={ink.muted} />
        </Tap>
        <Tap
          id="new-list"
          label="New list"
          press={() => creating.set(true)}
          style={[
            row,
            center,
            {
              gap: 6,
              minHeight: 38,
              paddingHorizontal: 14,
              borderRadius: radius.round,
              backgroundColor: ink.glass,
            },
          ]}
        >
          <Icon name="plus" size={14} color={ink.accent} />
          <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>New list</Text>
        </Tap>
      </Scroll>
      {creating()
        ? (
          <ListFormModal
            title="New list"
            submitLabel="Create list"
            close={() => creating.set(false)}
            onSubmit={(name) => createList(name)}
          />
        )
        : null}
    </View>
  );
}

/** Lists summary shown on the Profile panel. */
export function ProfileLists() {
  void ensureLists();
  const cards = useListDirectory(saved);
  const savedLabel = () => cards.savedCount() == null ? "" : plural(cards.savedCount()!, "title");
  return (
    <View style={{ gap: 14 }}>
      <Group title="Lists" note={String(cards.count() ?? "")}>
        <Tap
          id="profile-list-saved"
          label={"My list, " + savedLabel()}
          press={() => openSection("My list")}
          style={[row, {
            gap: 14,
            paddingHorizontal: 18,
            minHeight: 56,
            borderTopWidth: 1,
            borderColor: ink.rule,
          }]}
        >
          <Icon name="bookmark" size={16} color={ink.accent} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={[type.title, { fontSize: 15, numberOfLines: 1 }]}>My list</Text>
            <Text style={[type.meta, { fontSize: 12 }]}>Default list</Text>
          </View>
          <Value text={savedLabel()} />
          <Icon name="right" size={14} color={ink.muted} />
        </Tap>
        <Each of={cards.lists()} key={(l) => l.id}>
          {(l) => (
            <Tap
              id={"profile-list-" + l().id}
              label={l().name + ", " + plural(l().count, "title")}
              press={() => openSection("My list", l().id)}
              style={[row, {
                gap: 14,
                paddingHorizontal: 18,
                minHeight: 56,
                borderTopWidth: 1,
                borderColor: ink.rule,
              }]}
            >
              <Icon name="queue" size={16} color={ink.secondary} />
              <Text style={[type.title, { flex: 1, fontSize: 15, numberOfLines: 1 }]}>
                {l().name}
              </Text>
              <Value text={plural(l().count, "title")} />
              <Icon name="right" size={14} color={ink.muted} />
            </Tap>
          )}
        </Each>
      </Group>
      {cards.directory.problem()
        ? (
          <Notice
            tone="fair"
            text={cards.directory.problem()}
            action={<Button small label="Retry" press={cards.directory.retry} />}
          />
        )
        : null}
      {listsStatus().error
        ? (
          <Notice
            id="profile-lists-error"
            tone="fair"
            text={"Could not load your named lists. " + listsStatus().error}
            action={
              <Button
                small
                id="profile-lists-retry"
                icon="restart"
                label="Retry"
                press={() => void refreshLists()}
              />
            }
          />
        )
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          label={cards.savedCount() == null ? "My list" : "My list (" + cards.savedCount() + ")"}
          icon="bookmark"
          id="my-list"
          primary
          press={() => openSection("My list")}
        />
        <Button
          label="All lists"
          icon="queue"
          id="all-lists"
          press={() => openSection("My list", ":overview")}
        />
      </View>
    </View>
  );
}
