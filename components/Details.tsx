import { computed, type JSX, openUrl, Scroll, type ScrollRef, signal, Text, View } from "nsh";
import { toneScope } from "./ArtTone";
import { capitals, t, tx } from "../i18n";
import { fromServer } from "../i18n/server";
import { unfolded } from "../store";
import type { Art, Clip, Credit, Suggestion } from "../model";
import {
  center,
  compact,
  curve,
  fill,
  handheld,
  ink,
  inset,
  radius,
  reduceMotion,
  rounding,
  row,
  spill,
  type,
} from "../theme";
import { ArtView, Tap, Tip } from "./Controls";
import { Icon } from "./Icon";
import { Heading, scrollGuard } from "./Layout";
import { StripArrows, stripStop } from "./StripArrows";

export interface Cell {
  label: string;
  value: string;
  note?: string;
  color?: string;
}

// A strip of figures under a hero: ratings, runtime, quality, progress.
export function Ledger(p: { cells: Cell[] }) {
  return (
    <View
      style={{
        backgroundColor: ink.mutedGlass,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <Scroll
        {...scrollGuard()}
        horizontal
        scrollbar={false}
        contentStyle={{ flexGrow: 1, flexDirection: "row", paddingHorizontal: inset() - 18 }}
      >
        <Each of={p.cells} key={(c) => c.label}>
          {(cell, i) => (
            <View
              accessible
              accessibilityLabel={cell().label + ": " + cell().value +
                (cell().note ? ", " + cell().note : "")}
              style={{
                flexGrow: 1,
                minWidth: compact() ? 118 : 132,
                maxWidth: compact() ? 260 : undefined,
                paddingHorizontal: 18,
                paddingVertical: 14,
                gap: 5,
                borderLeftWidth: i() ? 1 : 0,
                borderColor: ink.rule,
              }}
            >
              <Text style={[type.mono, { fontSize: 10 }]}>{capitals(cell().label)}</Text>
              <Text style={[type.figure, { color: cell().color ?? ink.text, numberOfLines: 1 }]}>
                {cell().value}
              </Text>
              {cell().note
                ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{cell().note}</Text>
                : null}
            </View>
          )}
        </Each>
      </Scroll>
    </View>
  );
}

export function Section(p: {
  title: string;
  count?: number;
  children: JSX.Element;
  flush?: boolean;
  extra?: JSX.Element;
  mono?: boolean;
  note?: string;
}) {
  const tone = toneScope();
  const mono = p.mono ?? true;
  return (
    <View style={{ gap: 14, paddingHorizontal: p.flush ? 0 : inset() }}>
      <View style={[row, { gap: 10, minHeight: 40 }]}>
        {mono ? <Heading mono title={p.title} count={p.count} note={p.note} /> : (
          <>
            <Heading title={p.title} />
            {p.count != null
              ? <Text style={[type.mono, { color: tone().accent }]}>{p.count}</Text>
              : null}
          </>
        )}
        <View style={{ flex: 1 }} />
        {p.extra ?? null}
      </View>
      {mono ? <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -6 }} /> : null}
      {p.children}
    </View>
  );
}

// A section that starts as a one-line strip of small items and expands to
// its full rail or grid. The choice holds for that kind of section.
export function Fold<T>(p: {
  kind: string;
  title: string;
  items: readonly T[];
  keyOf: (t: T) => string;
  slimWidth: number;
  slim: (t: T) => JSX.Element;
  children: (toggle: JSX.Element) => JSX.Element;
}) {
  const open = () => !!unfolded()[p.kind];
  // The strip pages like a rail: whole items at a time, from the buttons or
  // a swipe, so none is left cut at the start.
  let strip: ScrollRef | undefined;
  const x = signal(0);
  const viewport = signal(0);
  const step = () => p.slimWidth + 10;
  const max = computed(() => Math.max(0, p.items.length * step() - 10 - viewport()));
  function move(direction: number) {
    const next = stripStop({ x: x(), max: max(), step: step(), room: viewport() + 10, direction });
    strip?.scrollTo({ x: next, animated: !reduceMotion() });
  }
  const toggle = (
    <Tap
      depth="raised"
      id={"fold-" + p.kind}
      label={open()
        ? t("Show less of {title}", { title: p.title })
        : t("Show all of {title}", { title: p.title })}
      selected={open()}
      press={() => unfolded.update((all) => ({ ...all, [p.kind]: !open() }))}
      style={[row, {
        gap: 6,
        height: 34,
        paddingHorizontal: 12,
        borderRadius: radius.round,
        backgroundColor: ink.surface,
      }]}
    >
      <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>
        {open() ? t("Show less") : tx("the whole text", "Show all")}
      </Text>
      <View style={{ transform: [{ rotate: open() ? "-90deg" : "90deg" }] }}>
        <Icon name="right" size={13} color={ink.muted} />
      </View>
    </Tap>
  );
  return (
    <>
      {open()
        ? (
          p.children(toggle)
        )
        : (
          <View style={{ gap: 10 }}>
            <View style={[row, { gap: 10, minHeight: 40 }]}>
              <Heading mono title={p.title} count={p.items.length} />
              <View style={{ flex: 1 }} />
              {toggle}
              {max() > 1 && !handheld()
                ? (
                  <StripArrows
                    id={"fold-" + p.kind}
                    title={p.title}
                    x={x()}
                    max={max()}
                    move={move}
                  />
                )
                : null}
            </View>
            <View style={{ height: 1, backgroundColor: ink.rule, marginTop: -4 }} />
            <Scroll
              {...scrollGuard()}
              ref={(v) => {
                strip = v;
              }}
              horizontal
              scrollbar={false}
              snapToInterval={step()}
              onLayout={(e) => viewport.set(e.bounds.size.width)}
              onScroll={(e) => x.set(e.offset.x)}
              onScrollEnd={(e) => x.set(e.offset.x)}
              scrollEventThrottle={48}
              style={spill.row}
              contentStyle={{ flexDirection: "row", gap: 10, ...spill.content }}
            >
              <Each of={p.items} key={p.keyOf}>
                {(entry) => <View style={{ width: p.slimWidth }}>{p.slim(entry())}</View>}
              </Each>
            </Scroll>
          </View>
        )}
    </>
  );
}

// One line in a collapsed section: a small image, a name, and a note.
export function SlimItem(p: {
  id: string;
  label: string;
  title: string;
  note?: string;
  art?: Art;
  shape: "round" | "poster" | "wide";
  initials?: string;
  dim?: boolean;
  press?: () => void;
}) {
  const box = p.shape === "round"
    ? { width: 40, height: 40 }
    : p.shape === "poster"
    ? { width: 32, height: 48 }
    : { width: 76, height: 43 };
  const body = (
    <View style={[row, { gap: 10, padding: 4, opacity: p.dim ? 0.62 : 1 }]}>
      <View
        style={[center, box, {
          borderRadius: p.shape === "round" ? 20 : 5,
          borderCurve: curve(),
          overflow: "hidden",
        }]}
      >
        {p.art
          ? <ArtView src={p.art} position="50% 20%" stands />
          : (
            <View style={[fill, center, { backgroundColor: ink.raised }]}>
              <Text style={[type.meta, { fontSize: 11, color: ink.muted }]}>
                {p.initials ?? ""}
              </Text>
            </View>
          )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.title, { fontSize: 13, numberOfLines: 1 }]}>{p.title}</Text>
        {p.note
          ? <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>{p.note}</Text>
          : null}
      </View>
    </View>
  );
  return p.press
    ? (
      <Tap id={p.id} label={p.label} press={p.press} style={{ ...rounding.button }}>
        {body}
      </Tap>
    )
    : (
      <View accessible accessibilityLabel={p.label}>
        {body}
      </View>
    );
}

// Label and value rows, such as the credits beside a synopsis.
export function Facts(p: { rows: [string, string][] }) {
  return (
    <View style={{ gap: 12 }}>
      <Each of={p.rows.filter((r) => r[1])} key={(r) => r[0]}>
        {(r) => (
          <View style={[row, { gap: 14, alignItems: "flex-start" }]}>
            <Text style={[type.mono, { width: 112, paddingTop: 3 }]}>{capitals(r()[0])}</Text>
            <Text style={[type.label, { flex: 1, color: ink.secondary, lineHeight: 20 }]}>
              {r()[1]}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** Facts side by side, one line each. A pointer on a line that may be cut shows it whole. */
export function FactColumns(p: { rows: [string, string][]; columns: number }) {
  const known = () => p.rows.filter((r) => r[1]);
  const parts = () => {
    const each = Math.ceil(known().length / p.columns);
    return Array.from({ length: p.columns }, (_, i) => known().slice(i * each, (i + 1) * each));
  };
  return (
    <View style={[row, { gap: 28, alignItems: "flex-start" }]}>
      <Each of={parts()} key={(_, i) => i}>
        {(part) => (
          <View style={{ flex: 1, minWidth: 0, gap: 10 }}>
            <Each of={part()} key={(r) => r[0]}>
              {(r) => (
                <View
                  accessible
                  accessibilityLabel={r()[0] + ": " + r()[1]}
                  tooltip={r()[1].length > 22 ? <Tip label={r()[1]} /> : undefined}
                  style={[row, { gap: 12 }]}
                >
                  <Text style={[type.mono, { width: 104, numberOfLines: 1 }]}>
                    {capitals(r()[0])}
                  </Text>
                  <Text
                    style={[type.label, {
                      flex: 1,
                      minWidth: 0,
                      color: ink.secondary,
                      lineHeight: 20,
                      numberOfLines: 1,
                    }]}
                  >
                    {r()[1]}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

/** Words that open something when they are pressed. */
export function LinkChips(p: { items: string[]; tone?: string; open: (item: string) => void }) {
  return (
    <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
      <Each of={p.items}>
        {(item) => (
          <Tap
            depth="raised"
            label={t("Browse {item}", { item: item() })}
            press={() => p.open(item())}
            hover={{ backgroundColor: ink.raised }}
            style={{
              paddingHorizontal: 11,
              paddingVertical: 6,
              borderRadius: radius.round,
              backgroundColor: ink.surface,
              borderWidth: p.tone ? 1 : 0,
              borderColor: p.tone,
            }}
          >
            <Text style={[type.meta, { color: p.tone ?? ink.secondary }]}>{item()}</Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

// A credited person: portrait, name, and the character or job.
export function FaceTile(p: { credit: Credit; prefix: string; press: () => void }) {
  return (
    <Tap
      id={p.prefix + "-" + p.credit.person}
      label={p.credit.character
        ? t("{name} as {character}", { name: p.credit.name, character: p.credit.character })
        : p.credit.name}
      press={p.press}
      hover={{ opacity: 0.84 }}
      style={{ gap: 9, ...rounding.art }}
    >
      <View
        style={[center, {
          width: "100%",
          aspectRatio: 2 / 3,
          ...rounding.art,
          overflow: "hidden",
        }]}
      >
        {p.credit.photo
          ? <ArtView src={p.credit.photo} position="50% 22%" />
          : (
            <View style={[fill, center, { backgroundColor: ink.raised }]}>
              <Text style={[type.section, { color: ink.muted, fontSize: 26 }]}>
                {initials(p.credit.name)}
              </Text>
            </View>
          )}
      </View>
      <View style={{ gap: 3 }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{p.credit.name}</Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
          {p.credit.character ?? fromServer(p.credit.job) ?? ""}
        </Text>
      </View>
    </Tap>
  );
}

export const watchUrl = (clip: Clip) => "https://www.youtube.com/watch?v=" + clip.id;

export function ClipCard(p: { clip: Clip }) {
  return (
    <Tap
      id={"clip-" + p.clip.id}
      label={t("Watch {title} on YouTube", { title: p.clip.title })}
      press={() => void openUrl(watchUrl(p.clip))}
      hover={{ opacity: 0.84 }}
      style={{ gap: 9, ...rounding.art }}
    >
      <View
        style={{
          width: "100%",
          aspectRatio: 16 / 9,
          ...rounding.art,
          overflow: "hidden",
          boxShadow: ink.coverShadow,
        }}
      >
        <ArtView src={p.clip.thumb} fallback={p.clip.kind} />
        <View
          style={[fill, {
            backgroundImage: ink.bottom,
            padding: 10,
            justifyContent: "space-between",
          }]}
        >
          <Text
            style={[
              type.mono,
              {
                alignSelf: "flex-start",
                color: ink.onArt,
                fontSize: 10,
                paddingHorizontal: 7,
                paddingVertical: 4,
                borderRadius: 5,
                backgroundColor: ink.artPill,
              },
            ]}
          >
            {capitals(p.clip.kind)}
          </Text>
          <View
            style={[
              center,
              {
                width: 34,
                height: 34,
                borderRadius: 17,
                borderCurve: curve(),
                backgroundColor: ink.artPill,
                borderColor: ink.track,
                borderWidth: 1,
              },
            ]}
          >
            <Icon name="play" size={14} />
          </View>
        </View>
      </View>
      <Text style={[type.title, { fontSize: 14, numberOfLines: 2 }]}>{p.clip.title}</Text>
    </Tap>
  );
}

// A recommendation outside the library: shown for context, not opened.
export function Elsewhere(p: { item: Suggestion }) {
  return (
    <View
      accessible
      accessibilityLabel={t("{title}, not in your library", { title: p.item.title })}
      style={{ opacity: 0.66 }}
    >
      <View
        style={{ width: "100%", aspectRatio: 2 / 3, ...rounding.art, overflow: "hidden" }}
      >
        <ArtView src={p.item.poster} radius={radius.art} fallback={p.item.title} stands />
        <View
          style={[fill, {
            backgroundImage: ink.bottom,
            justifyContent: "space-between",
            padding: 11,
          }]}
        >
          <Text
            style={[
              type.mono,
              {
                alignSelf: "flex-start",
                color: ink.onArt,
                fontSize: 9.5,
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 4,
                backgroundColor: ink.artPill,
              },
            ]}
          >
            {capitals(t("Not in library"))}
          </Text>
          <View style={{ gap: 3 }}>
            <Text style={[type.title, { fontSize: 14, numberOfLines: 2, color: ink.onArt }]}>
              {p.item.title}
            </Text>
            {p.item.year
              ? (
                <Text style={[type.meta, { fontSize: 12, color: ink.onArtSoft }]}>
                  {p.item.year}
                </Text>
              )
              : null}
          </View>
        </View>
      </View>
    </View>
  );
}

export function LinkChip(p: { name: string; url: string }) {
  return (
    <Tap
      depth="raised"
      id={"link-" + p.name}
      label={t("Open {name}", { name: p.name })}
      press={() => void openUrl(p.url)}
      style={[
        row,
        {
          gap: 6,
          height: 36,
          paddingHorizontal: 13,
          borderRadius: radius.round,
          backgroundColor: ink.surface,
        },
      ]}
    >
      <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>{p.name}</Text>
      <Icon name="right" size={13} color={ink.muted} />
    </Tap>
  );
}

// A person in a search result or relation list: portrait, name, and a note.
export function PersonChip(
  p: { id: string; name: string; photo?: Art; note: string; press: () => void },
) {
  return (
    <Tap
      depth="raised"
      id={"person-" + p.id}
      label={p.name + ", " + p.note}
      press={p.press}
      style={[
        row,
        {
          gap: 10,
          paddingLeft: 5,
          paddingRight: 15,
          height: 52,
          borderRadius: radius.round,
          backgroundColor: ink.surface,
        },
      ]}
    >
      <View
        style={[center, {
          width: 42,
          height: 42,
          borderRadius: 21,
          borderCurve: curve(),
          overflow: "hidden",
        }]}
      >
        {p.photo
          ? <ArtView src={p.photo} position="50% 20%" />
          : (
            <View style={[fill, center, { backgroundColor: ink.raised }]}>
              <Text style={[type.label, { color: ink.muted, fontSize: 13 }]}>
                {initials(p.name)}
              </Text>
            </View>
          )}
      </View>
      <View style={{ gap: 2, flexShrink: 1, maxWidth: 260 }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{p.name}</Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.note}</Text>
      </View>
    </Tap>
  );
}
