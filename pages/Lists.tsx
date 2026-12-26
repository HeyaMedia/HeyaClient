// Named lists ("All lists"): overview, list detail page with virtualized grid
// and load-more, create/rename form modal, and the
// compact links shown on My list and Profile.
import { batch, cleanup, computed, effect, List, Scroll, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { Path, type PathPart, sectionPart } from "../components/Path";

import { ApiError } from "../api/client";
import type { BrowseQuery } from "../api/catalog";
import { type Rows, useBrowseList } from "../api/browseList";
import {
  createList,
  deleteList,
  ensureLists,
  findList,
  listNameProblem,
  type ListResult,
  listsSection,
  listsStatus,
  type NamedList,
  namedLists,
  pinList,
  refreshLists,
  removeFromList,
  renameList,
  savedChoices,
  savedName,
  type SavedRow,
  useListDirectory,
} from "../api/lists";
import { SeasonTile } from "./Sections";
import {
  compactGrid,
  current,
  type Entry,
  listSection,
  openSection,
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
  mainWidth,
  radius,
  roomWidth,
  rounding,
  row,
  tileWidth,
  type,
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
import { noLibrary } from "../components/noLibrary";
import { MenuButton } from "../components/Menu";
import { Icon } from "../components/Icon";
import { FilterBar, Page, scrollGuard, softEnds } from "../components/Layout";
import { ListEnd } from "../components/BrowseControls";
import { Modal } from "../components/Modal";
import { confirmation, Notice } from "./admin/parts";
import { Group, Value } from "./settings/controls";
import { BrowseLoadState } from "../components/BrowseLoadState";
import { AudiobookCard } from "./podcasts/Cards";
import { Retry } from "../components/Retry";

/** Asks before a list goes. `done` runs after it did, `now` gives the list as it is by then. */
const deletion = (
  ask: ReturnType<typeof confirmation>,
  list: NamedList,
  now: () => NamedList | undefined,
  done?: () => void,
): void =>
  ask.ask({
    title: t("Delete “{name}”", { name: list.name }),
    text: plural(
      list.count,
      "Delete the list “{name}” ({n} title)? The titles stay in your library.",
      "Delete the list “{name}” ({n} titles)? The titles stay in your library.",
      { name: list.name },
    ),
    action: t("Delete list"),
    run: async () => {
      const res = await deleteList(list.id);
      if (res.ok) return done?.();
      // After another device's change, the question names the list as it is now.
      const next = untracked(now);
      if (next) deletion(ask, next, now, done);
      throw refusal(res.error || t("Could not delete the list."));
    },
  });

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
  submitLabel: string;
  close: () => void;
  onSubmit: (name: string) => Promise<ListResult>;
}) {
  const name = signal(p.initial ?? "");
  const checked = signal(false);
  const busy = signal(false);
  const serverError = signal("");
  const validation = computed(() => listNameProblem(name()));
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
      else serverError.set(result.error || t("Could not save the list."));
    } finally {
      busy.set(false);
    }
  }

  return (
    <Modal
      form
      label={p.title}
      title={p.title}
      eyebrow={t("All lists")}
      closeId="close-list-form"
      close={p.close}
      width={460}
    >
      <View style={{ gap: 16 }}>
        <NameField
          id="list-name-input"
          label={t("List name")}
          value={name}
          change={(v) => {
            name.set(v);
            if (serverError()) serverError.set("");
          }}
          placeholder={t("For example, Weekend movies")}
          error={() => serverError() || (checked() ? validation() : "")}
          hint={t("Give each list its own name.")}
          errorId="list-form-error"
          disabled={busy}
          submit={() => void submit()}
        />
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            id="list-form-cancel"
            quiet
            label={t("Cancel")}
            press={p.close}
            disabled={busy()}
          />
          <Button
            id="list-form-save"
            primary
            label={busy() ? t("Saving…") : p.submitLabel}
            disabled={busy()}
            press={() => void submit()}
          />
        </View>
      </View>
    </Modal>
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
            label={t("Edit rules")}
            run={() => openList("smart:" + p.list.id)}
          />
        )
        : null}
      <Action
        icon="home"
        label={p.list.pinned == null ? t("Show on Home") : t("Take off Home")}
        run={() => void pinList(p.list, p.list.pinned == null)}
      />
    </>
  );
}

/** The width of a page of lists, beside the sidebar when a section shows one. */
/** Movies > All lists. The lists belong to the account when no section led to them. */
export const listPath = (page: Entry): PathPart[] => [
  sectionPart(listSection(page) ?? "Profile"),
  { id: "all-lists", label: t("All lists"), open: () => openList(":overview") },
];
export const listRoom = (page: Entry) => () => (listSection(page) ? mainWidth() : roomWidth());

/** Overview grid of the default "My list" and every named list. */
export function ListsOverview() {
  void ensureLists();
  const creating = signal(false);
  const renaming = signal<NamedList | null>(null);
  const ask = confirmation();

  const page = untracked(current);
  const room = listRoom(page);
  const cards = useListDirectory(saved, page.libraryScope, page);
  const savedLabel = () =>
    cards.savedCount() == null ? "" : plural(cards.savedCount()!, "{n} title", "{n} titles");
  const count = computed(() => columns(room() - inset() * 2, compact() ? 156 : 196));
  const size = computed(() => tileWidth(room() - inset() * 2, count()));
  const totalLists = cards.count;

  const confirmDelete = (list: NamedList) => deletion(ask, list, () => findList(list.id));
  const entries = (l: () => NamedList) => (
    <>
      <Action
        icon="info"
        label={t("Open")}
        run={() => openList(l().id, cards.destination(l().id))}
      />
      <ListActions list={l()} />
      <Divider />
      <Action icon="settings" label={t("Rename…")} run={() => renaming.set(l())} />
      <Action danger icon="close" label={t("Delete…")} run={() => confirmDelete(l())} />
    </>
  );

  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 46, gap: 22 }}>
        <View style={[row, { gap: 16, alignItems: "flex-end", flexWrap: "wrap" }]}>
          <View style={{ gap: 6, flex: 1, minWidth: 200 }}>
            <Path parts={listPath(page).slice(0, 1)} accent={ink.accent} />
            <Text
              role="header"
              style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}
            >
              {t("All lists")}
            </Text>
            <Text style={type.mono}>
              {totalLists() == null ? "" : capitals(plural(totalLists()!, "{n} list", "{n} lists"))}
            </Text>
          </View>
          <Button
            id="new-smart-list"
            icon="filters"
            label={t("New smart list")}
            press={() => openList("smart:")}
          />
          <Button
            id="new-list"
            primary
            icon="plus"
            label={t("New list")}
            press={() => creating.set(true)}
          />
        </View>

        {listsStatus().error
          ? (
            <Notice
              id="lists-error"
              tone="poor"
              text={t("Could not load your lists. {error}", { error: listsStatus().error })}
              action={
                <Retry
                  small
                  id="lists-retry"
                  icon="restart"
                  label={t("Retry")}
                  press={() => void refreshLists()}
                />
              }
            />
          )
          : !listsStatus().loaded
          ? (
            <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
              {capitals(t("Loading lists…"))}
            </Text>
          )
          : null}

        {cards.directory.problem()
          ? (
            <Notice
              tone="poor"
              text={cards.directory.problem()}
              action={<Retry small label={t("Retry")} press={cards.directory.retry} />}
            />
          )
          : null}
        {listsStatus().loaded && !namedLists().length
          ? (
            <Text testID="lists-hint" style={type.body}>
              {t(
                "Make a list with New list. To add a movie or show, right-click it and choose Add to list.",
              )}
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
              title={t("My list")}
              subtitle={cards.savedCount() === 0
                ? t("Default  ·  Empty")
                : savedLabel()
                ? t("Default  ·  {savedLabel}", { savedLabel: savedLabel() })
                : t("Default")}
              label={t("My list, default list, {savedLabel}", { savedLabel: savedLabel() })}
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
                        l().rules ? t("Smart") : "",
                        l().count === 0 ? t("Empty") : plural(l().count, "{n} title", "{n} titles"),
                        l().pinned == null ? "" : t("On Home"),
                      ].filter(Boolean).join("  ·  ")}
                      label={plural(l().count, "{name}, {n} title", "{name}, {n} titles", {
                        name: l().name,
                      })}
                      shape="square"
                      src={cards.art(l())}
                      icon="queue"
                      press={() => openList(l().id, cards.destination(l().id))}
                    />
                  }
                >
                  {entries(l)}
                </Actions>
                <View style={[row, { justifyContent: "flex-end", minHeight: 44 }]}>
                  <MoreActions
                    id={"list-more-" + l().id}
                    label={t("Actions for {name}", { name: l().name })}
                  >
                    {entries(l)}
                  </MoreActions>
                </View>
              </View>
            )}
          </Each>
        </View>
        {cards.directory.first() && !cards.directory.done()
          ? (
            cards.directory.failed() ? <ListEnd state={cards.directory} /> : (
              <Button
                label={t("More lists")}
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
            title={t("New list")}
            submitLabel={t("Create list")}
            close={() => creating.set(false)}
            onSubmit={(name) => createList(name)}
          />
        )
        : null}
      {renaming()
        ? (
          <ListFormModal
            title={t("Rename list")}
            initial={renaming()!.name}
            submitLabel={t("Save")}
            close={() => renaming.set(null)}
            onSubmit={(name) => renameList(renaming()!.id, name)}
          />
        )
        : null}
      {ask.view()}
    </Page>
  );
}

function SavedTile(p: { row: SavedRow; list?: NamedList; posters?: boolean }) {
  const remove = () => {
    if (p.list) void removeFromList(p.list.id, p.row.id, savedName(p.row));
  };
  // A new copy of the row keeps its tile.
  const kind = computed(() => p.row.kind);
  const listed = computed(() => !!p.list);
  return (
    <View style={{ gap: 4 }}>
      {kind() === "title"
        ? (
          <TitleCard
            item={(p.row as Extract<SavedRow, { kind: "title" }>).title}
            prefix="result"
            uniform={!p.posters}
            badge
          />
        )
        : kind() === "audiobook"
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
            label={t("Remove")}
            about={savedName(p.row)}
            id={"remove-item-" + p.row.id}
            press={remove}
          />
        )
        : null}
    </View>
  );
}

/** A saved page uses the same ordered grid for books, listening and video. */
export function SavedPage(p: { listKey?: string }) {
  void ensureLists();
  const page = untracked(current);
  const room = listRoom(page);
  const key = p.listKey;
  const all = "all";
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
  const known = computed(() => listsStatus().loaded);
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
    (layout()?.filters ?? []).map((g) => ({
      id: g.id!,
      title: fromServer(g.title) + " · " + g.total,
    }));
  const choices = () => layout()?.sorts ?? [];
  const selectedSort = () => fromServer(choices().find((o) => o.id === sort())?.label) ?? "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  effect(() => {
    if (key) listsSection.revision();
    const members = ids()?.join("\n");
    if (members == null || (key && listsSection.busy())) return;
    const seen = seenItems.get(page);
    if (seen !== undefined && seen !== members) {
      if (!server.first()) return;
      clearTimeout(timer);
      if (key) server.reload();
      else timer = setTimeout(server.reload, 450);
    }
    seenItems.set(page, members);
  });
  const result = computed((): readonly SavedRow[] | Rows<SavedRow> => {
    const rows = server.rows();
    // Keep an optimistic removal hidden until the profile operation settles.
    if (!key || !list() || smart()) return rows;
    const visible = new Set(list()!.items);
    return rows.slice().filter((subject) => visible.has(subject.id));
  });

  const count = computed(() =>
    columns(room() - inset() * 2, compactGrid() ? 119 : compact() ? 136 : 164)
  );
  const size = computed(() => tileWidth(room() - inset() * 2, count()));
  const tally = () => server.first()?.page?.total;
  const empty = computed(() => layout()?.empty);
  // The rows stay mounted, at their place, while a refresh brings new copies.
  const waiting = computed(() => !server.ready());
  const filled = computed(() => result().length > 0);
  const missing = computed(() => !!key && !list());
  const savedTotal = () => layout()?.filters.find((g) => g.id === "all")?.total;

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

  const confirmDelete = () => {
    const l = untracked(list);
    if (l) deletion(ask, l, list, () => openList(":overview"));
  };

  const backLink = <Path parts={listPath(page)} accent={ink.accent} />;

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {missing() && listsStatus().error
        ? (
          <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 16 }}>
            {backLink}
            <Notice
              id="lists-error"
              tone="poor"
              text={t("Could not load this list. {error}", { error: listsStatus().error })}
              action={
                <Retry
                  small
                  id="lists-retry"
                  icon="restart"
                  label={t("Retry")}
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
              {capitals(t("Loading list…"))}
            </Text>
          </View>
        )
        : missing()
        ? (
          <View style={{ flex: 1, paddingHorizontal: inset(), paddingTop: 26 }}>
            {backLink}
            <Empty
              title={t("List not found")}
              text={t("This list was deleted or is no longer available.")}
              action={t("View all lists")}
              press={() => openList(":overview")}
            />
          </View>
        )
        : (
          <>
            <View style={{ paddingHorizontal: inset(), paddingTop: 22, gap: 14 }}>
              <View style={{ gap: 6 }}>
                {key ? backLink : <Path parts={listPath(page).slice(0, 1)} accent={ink.accent} />}
                <Text
                  role="header"
                  style={[compact() ? type.page : type.display, { fontSize: compact() ? 28 : 40 }]}
                >
                  {list()?.name ?? fromServer(layout()?.title) ?? t("My list")}
                </Text>
                {!key ? <MyListsStrip count={savedTotal()} scope={scope} /> : null}
              </View>
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Text style={[type.mono, compact() ? { width: "100%" } : { flex: 1 }]}>
                  {tally() == null ? "" : capitals(plural(tally()!, "{n} title", "{n} titles"))}
                </Text>
                {choices().length
                  ? (
                    <MenuButton
                      accessibilityLabel={t("Sort by {selectedSort}", {
                        selectedSort: selectedSort(),
                      })}
                      testID="sort"
                      items={choices().map((o) => ({
                        ...o,
                        label: fromServer(o.label),
                        checked: o.id === sort(),
                      }))}
                      onSelect={(e) => {
                        if (page.sort !== e.id) {
                          page.offsets.results = 0;
                          page.focus = undefined;
                        }
                        page.sort = e.id;
                        preference.save(filter(), e.id);
                        sort.set(e.id);
                      }}
                      style={[
                        row,
                        {
                          gap: 8,
                          minHeight: 44,
                          paddingHorizontal: 14,
                          ...rounding.button,
                          backgroundColor: ink.glass,
                        },
                      ]}
                    >
                      <Icon name="sort" size={15} color={ink.secondary} />
                      <Text style={[type.mono, { color: ink.text }]}>
                        {capitals(selectedSort())}
                      </Text>
                    </MenuButton>
                  )
                  : null}
                <Circle
                  id="density"
                  label={compactGrid() ? t("Larger posters") : t("Smaller posters")}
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
                            label={t("Edit rules")}
                            press={() => openList("smart:" + key)}
                          />
                        )
                        : null}
                      {!list() ? null : (
                        <Button
                          small
                          id="pin-list"
                          icon="home"
                          label={list()!.pinned == null ? t("Show on Home") : t("Take off Home")}
                          press={() => void pinList(list()!, list()!.pinned == null)}
                        />
                      )}
                      <Button
                        small
                        id="rename-list"
                        icon="settings"
                        label={t("Rename")}
                        press={() => renaming.set(true)}
                      />
                      <Button
                        small
                        id="delete-list"
                        icon="close"
                        label={t("Delete")}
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
                  keyExtractor={(subject) => subject.id}
                  numColumns={count()}
                  style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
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
                  {...noLibrary(undefined, server.reload, t("Try again"))}
                />
              )
              : empty() === "no_matches"
              ? (
                <Empty
                  title={t("No matching titles")}
                  text={t("Switch back to All to see the rest of this list.")}
                  action={t("Show all")}
                  press={() => choose(all)}
                />
              )
              : (
                <Empty
                  title={smart()
                    ? t("Nothing matches now")
                    : key
                    ? t("This list is empty")
                    : t("Your list is empty")}
                  text={smart() ? t("Titles appear here as soon as they match the rules.") : t(
                    "Save movies, shows, music, books, or audiobooks from their page to find them here.",
                  )}
                  action={t("Browse movies")}
                  press={() => openSection("Movies")}
                />
              )}
          </>
        )}

      {renaming() && list()
        ? (
          <ListFormModal
            title={t("Rename list")}
            initial={list()!.name}
            submitLabel={t("Save")}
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
function MyListsStrip(p: { count?: number; scope?: string }) {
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
          label={p.count == null
            ? t("My list")
            : plural(p.count, "My list, {n} title", "My list, {n} titles")}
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
          <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>{t("My list")}</Text>
          <Text style={[type.meta, { fontSize: 12, color: ink.accent }]}>
            {p.count == null ? "" : String(p.count)}
          </Text>
        </Tap>
        <Each of={cards.lists()} key={(l) => l.id}>
          {(l) => (
            <Tap
              depth="raised"
              id={"list-chip-" + l().id}
              label={plural(l().count, "{name}, {n} title", "{name}, {n} titles", {
                name: l().name,
              })}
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
          depth="raised"
          id="all-lists"
          label={t("All lists")}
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
          <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>{t("All lists")}</Text>
          <Icon name="right" size={13} color={ink.muted} />
        </Tap>
        <Tap
          depth="raised"
          id="new-list"
          label={t("New list")}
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
          <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>{t("New list")}</Text>
        </Tap>
      </Scroll>
      {creating()
        ? (
          <ListFormModal
            title={t("New list")}
            submitLabel={t("Create list")}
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
  const savedLabel = () =>
    cards.savedCount() == null ? "" : plural(cards.savedCount()!, "{n} title", "{n} titles");
  return (
    <View style={{ gap: 14 }}>
      <Group title={t("Lists")} note={String(cards.count() ?? "")}>
        <Tap
          id="profile-list-saved"
          label={t("My list, {savedLabel}", { savedLabel: savedLabel() })}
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
            <Text style={[type.title, { fontSize: 15, numberOfLines: 1 }]}>{t("My list")}</Text>
            <Text style={[type.meta, { fontSize: 12 }]}>{t("Default list")}</Text>
          </View>
          <Value text={savedLabel()} />
          <Icon name="right" size={14} color={ink.muted} />
        </Tap>
        <Each of={cards.lists()} key={(l) => l.id}>
          {(l) => (
            <Tap
              id={"profile-list-" + l().id}
              label={plural(l().count, "{name}, {n} title", "{name}, {n} titles", {
                name: l().name,
              })}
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
              <Value text={plural(l().count, "{n} title", "{n} titles")} />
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
            action={<Retry small label={t("Retry")} press={cards.directory.retry} />}
          />
        )
        : null}
      {listsStatus().error
        ? (
          <Notice
            id="profile-lists-error"
            tone="fair"
            text={t("Could not load your named lists. {error}", { error: listsStatus().error })}
            action={
              <Retry
                small
                id="profile-lists-retry"
                icon="restart"
                label={t("Retry")}
                press={() => void refreshLists()}
              />
            }
          />
        )
        : null}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          label={cards.savedCount() == null
            ? t("My list")
            : t("My list ({savedCount})", { savedCount: cards.savedCount()! })}
          icon="bookmark"
          id="my-list"
          primary
          press={() => openSection("My list")}
        />
        <Button
          label={t("All lists")}
          icon="queue"
          id="all-lists"
          press={() => openSection("My list", ":overview")}
        />
      </View>
    </View>
  );
}
