import { cleanup, context, type JSX, openUrl, signal, Text, untracked, View } from "nsh";
import { describe, sessionVersion } from "../api/client";
import { hydrate } from "../api/catalog";
import { factPageSize, type Link, relatedItems, type Source } from "../api/facts";
import { number, t } from "../i18n";
import { current, openAlbum, openAudiobook, openPerson, openTitle } from "../store";
import { handheld, ink, row, type } from "../theme";
import { toneScope } from "./ArtTone";
import { Circle, Tap } from "./Controls";
import { Icon } from "./Icon";
import { factRadio, playFrom } from "./PlayFrom";
import { notify } from "./Toast";

// Song information may be inside the phone player as well as a sheet.
const leave = context<() => void>(() => {});
export function FactOverlay(p: { close: () => void; children: JSX.Element }) {
  const parent = leave();
  const exit = () => {
    p.close();
    parent();
  };
  return <leave.Provider value={exit}>{p.children}</leave.Provider>;
}

export function Attribution(p: { sources: Source[] }) {
  return (
    <Each of={p.sources} key={(s) => s.url + ":" + s.name + ":" + s.license}>
      {(source) => {
        const name = () => [source().name, source().license].filter(Boolean).join(" · ");
        const text = () => <Text style={[type.meta, { fontSize: 12 }]}>{name()}</Text>;
        return /^https?:\/\//i.test(source().url)
          ? (
            <Tap
              label={name()}
              press={() => void openUrl(source().url)}
              style={[row, { minHeight: handheld() ? 44 : 26, gap: 6 }]}
            >
              <Icon name="link" size={12} color={ink.muted} />
              {text()}
            </Tap>
          )
          : text();
      }}
    </Each>
  );
}

const identity = (item: Link, index: number) => [item.kind, item.item ?? item.key, index].join("-");

export function Links(p: { items: Link[]; prefix: string }) {
  return (
    <Each of={p.items} key={identity}>
      {(link, index) => <FactEntry link={link()} id={p.prefix + "-" + index()} />}
    </Each>
  );
}

function FactEntry(p: { link: Link; id: string }) {
  const tone = toneScope();
  const exit = leave();
  const busy = signal(false);
  const expanded = signal(false);
  const song = () => p.link.kind === "song" || p.link.kind === "track";
  const filter = () =>
    !p.link.item && p.link.key && (p.link.held ?? 0) > 0
      ? p.link.kind + ":" + p.link.key
      : undefined;
  const detail = () =>
    [
      p.link.year,
      p.link.note,
      filter() ? t("{count} in your library", { count: number(p.link.held!) }) : "",
    ].filter(Boolean).join(" · ");
  let live = true;
  cleanup(() => {
    live = false;
  });
  async function open() {
    const id = p.link.item;
    if (!id) return expanded.update((value) => !value);
    if (p.link.kind === "person") {
      exit();
      return openPerson(id, null);
    }
    const version = untracked(sessionVersion);
    const page = untracked(current);
    const here = () => live && version === untracked(sessionVersion) && page === untracked(current);
    busy.set(true);
    try {
      const model = await hydrate([id]);
      if (!here()) return;
      const item = model.homeItem(id);
      const track = model.tracksOn("results").find((track) => track.serverAudio?.id === id);
      if (item?.kind === "album") {
        exit();
        openAlbum(item.artist, item.album);
      } else if (item?.kind === "audiobook") {
        exit();
        openAudiobook(item.book);
      } else if (item?.kind === "title") {
        exit();
        openTitle(item.title);
      } else if (track?.artist && track.album) {
        exit();
        openAlbum(track.artist, track.album);
      } else notify(t("This item is no longer in your libraries."));
    } catch (error) {
      if (here()) notify(describe(error));
    } finally {
      if (live) busy.set(false);
    }
  }
  const name = (linked: boolean) => (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <Text style={[type.label, { color: linked ? tone().accent : ink.text }]}>{p.link.name}</Text>
      {detail() ? <Text style={type.meta}>{detail()}</Text> : null}
    </View>
  );
  return (
    <View style={{ gap: 4 }}>
      <View style={[row, { gap: 6 }]}>
        {p.link.item || filter()
          ? (
            <Tap
              id={p.id}
              label={[p.link.name, detail()].filter(Boolean).join(", ")}
              press={() => void open()}
              disabled={busy()}
              style={[row, { flex: 1, minWidth: 0, minHeight: handheld() ? 44 : 28, gap: 4 }]}
            >
              {name(true)}
              <Icon name={expanded() ? "down" : "right"} size={13} color={ink.muted} />
            </Tap>
          )
          : name(false)}
        {song() && p.link.item
          ? (
            <Circle
              id={p.id + "-play"}
              icon="play"
              label={t("Play {title}", { title: p.link.name })}
              press={() => {
                const id = p.link.item!;
                void playFrom(async () => (await hydrate([id])).tracksOn("results"));
              }}
            />
          )
          : null}
      </View>
      {p.link.people?.length
        ? (
          <View style={{ paddingLeft: 12, gap: 4 }}>
            <Links items={p.link.people} prefix={p.id + "-by"} />
          </View>
        )
        : null}
      {expanded() && filter()
        ? <Held fact={filter()!} count={p.link.held!} prefix={p.id + "-held"} />
        : null}
    </View>
  );
}

export function OwnedCoverFacts() {
  const open = signal(false);
  const title = () => t("Covers of songs you own");
  return (
    <View style={{ gap: 6 }}>
      <Tap
        id="owned-covers"
        label={title()}
        selected={open()}
        press={() => open.update((value) => !value)}
        style={[row, { minHeight: 44, gap: 8 }]}
      >
        <Text style={type.label}>{title()}</Text>
        <Icon name={open() ? "down" : "right"} size={14} color={ink.muted} />
      </Tap>
      {open() ? <Held fact="covers:owned" prefix="owned-covers-held" /> : null}
    </View>
  );
}

function Held(p: { fact: string; count?: number; prefix: string }) {
  const controller = new AbortController();
  cleanup(() => controller.abort());
  const items = signal<Link[]>([]);
  const more = signal(true);
  const busy = signal(false);
  const error = signal("");
  const starting = signal(false);
  const radio = () => /^(?:label:|place:|person:|covers:owned$)/.test(p.fact) && items().length > 0;
  async function startRadio() {
    starting.set(true);
    try {
      await factRadio(p.fact);
    } finally {
      if (!controller.signal.aborted) starting.set(false);
    }
  }
  const version = untracked(sessionVersion);
  async function load() {
    const offset = untracked(items).length;
    busy.set(true);
    error.set("");
    try {
      const rows = await relatedItems(p.fact, offset, controller.signal);
      if (controller.signal.aborted || version !== untracked(sessionVersion)) return;
      items.update((old) => [...old, ...rows]);
      more.set(
        p.count === undefined
          ? rows.length === factPageSize
          : rows.length > 0 && offset + rows.length < p.count,
      );
    } catch (e) {
      if (!controller.signal.aborted) error.set(describe(e));
    } finally {
      if (!controller.signal.aborted) busy.set(false);
    }
  }
  untracked(() => void load());
  return (
    <View style={{ paddingLeft: 14, gap: 8, borderLeftWidth: 1, borderColor: ink.rule }}>
      {radio()
        ? (
          <Tap
            id={p.prefix + "-radio"}
            label={t("Play a radio of this")}
            disabled={starting()}
            press={() => void startRadio()}
            style={[row, { minHeight: 44, gap: 8 }]}
          >
            <Icon name="play" size={14} color={ink.text} />
            <Text style={type.label}>
              {starting() ? t("Starting…") : t("Play a radio of this")}
            </Text>
          </Tap>
        )
        : null}
      <Links items={items()} prefix={p.prefix} />
      {error() ? <Text style={type.meta}>{error()}</Text> : null}
      {busy() ? <Text style={type.meta}>{t("Loading…")}</Text> : more()
        ? (
          <Tap
            id={p.prefix + "-more"}
            label={error() ? t("Try again") : t("Show more")}
            press={() => void load()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={type.label}>{error() ? t("Try again") : t("Show more")}</Text>
          </Tap>
        )
        : !items().length
        ? <Text style={type.meta}>{t("No titles in your library")}</Text>
        : null}
    </View>
  );
}
