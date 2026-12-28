// Where a page is: TV > show > season > episode. It stands above the title, and in the
// bar that shows once the title has scrolled away. A part with neighbors lists them when
// the pointer rests on it, and behind its arrow for the keyboard and touch.
import { computed, type JSX, Scroll, Text, View } from "nsh";
import { toneScope } from "./ArtTone";
import { HoverCard } from "nsh/base";
import { said, t } from "../i18n";
import type { Art } from "../model";
import { openSection, type Screen } from "../store";
import { center, compact, eases, handheld, ink, popupGlass, rounding, row, type } from "../theme";
import { ArtView, Tap } from "./Controls";
import { Icon } from "./Icon";
import { lineStyle, MenuButton, MenuLine, menuSurface } from "./Menu";

export interface PathPlace {
  id: string;
  label: string;
  /** Before the name, such as an episode's number. */
  lead?: string;
  note?: string;
  current?: boolean;
}
export interface PathPart {
  id: string;
  label: string;
  /** Opens the part's page. The page itself has none. */
  open?: () => void;
  /** The part and its neighbors, such as the seasons of a show. */
  places?: PathPlace[];
  /** What the neighbors are, such as "season". */
  what?: string;
  choose?: (id: string) => void;
}

const many = (part: PathPart) => (part.places?.length ?? 0) > 1;

/** A section of the app, such as Movies: where most paths begin. */
export const sectionPart = (
  name: Screen,
  area?: string,
  label: string = area ?? name,
): PathPart => ({
  id: "go-to-" + label.toLowerCase().replaceAll(" ", "-"),
  label: said(label),
  open: () => openSection(name, area),
});

/** The neighbors of a part as a menu behind a small arrow. */
export function Neighbors(p: { part: PathPart; id: string; size?: number; color?: string }) {
  return (
    <MenuButton
      testID={p.id}
      accessibilityLabel={t("Choose another {what}", { what: said(p.part.what) ?? t("page") })}
      items={p.part.places!.map(({ current, ...place }) => ({ ...place, checked: !!current }))}
      onSelect={(e) => p.part.choose?.(e.id)}
      style={[eases(), center, { width: 28, height: 28, ...rounding.button }]}
      hoverStyle={{ backgroundColor: ink.hover }}
    >
      <View style={{ transform: [{ rotate: "90deg" }] }}>
        <Icon name="right" size={p.size ?? 13} color={p.color ?? ink.muted} />
      </View>
    </MenuButton>
  );
}

function PlaceList(p: { part: PathPart; prefix: string }) {
  return (
    <Scroll style={{ maxHeight: 340 }}>
      <View>
        <Each of={p.part.places!} key={(i) => i.id}>
          {(place) => (
            <Tap
              id={p.prefix + "place-" + place().id}
              label={place().label}
              selected={!!place().current}
              press={() => p.part.choose?.(place().id)}
              hover={{ backgroundColor: ink.hover }}
              style={lineStyle({ checked: !!place().current, single: true })}
            >
              <MenuLine
                lead={place().lead}
                label={place().label}
                note={place().note}
                checked={place().current}
              />
            </Tap>
          )}
        </Each>
      </View>
    </Scroll>
  );
}

/** The height of a path, for a line of text that stands in its place. */
export const pathHeight = 32;
function Part(p: { part: PathPart; prefix: string; accent?: string }) {
  const listed = computed(() => many(p.part));
  const linked = computed(() => !!p.part.open);
  const link = () =>
    linked()
      ? (
        <Tap
          id={p.prefix + p.part.id}
          label={t("Go to {label}", { label: p.part.label })}
          press={() => p.part.open?.()}
          hover={{ backgroundColor: ink.hover }}
          style={{
            flexShrink: 1,
            minHeight: pathHeight,
            justifyContent: "center",
            paddingHorizontal: 7,
            ...rounding.button,
          }}
        >
          <Text
            style={[type.label, {
              fontSize: 13,
              numberOfLines: 1,
              color: p.accent ?? ink.secondary,
            }]}
          >
            {p.part.label}
          </Text>
        </Tap>
      )
      : (
        <Text
          style={[type.title, {
            fontSize: 14,
            flexShrink: 1,
            minWidth: 0,
            paddingHorizontal: 7,
            numberOfLines: 1,
          }]}
        >
          {p.part.label}
        </Text>
      );
  return (
    <View style={[row, { flexShrink: 1, minWidth: 0 }]}>
      {listed()
        ? (
          <>
            <HoverCard
              openDelay={350}
              closeDelay={300}
              placement="bottom"
              align="start"
              offset={4}
              trigger={link()}
              popupMacos={popupGlass()}
              popupStyle={menuSurface()}
            >
              <PlaceList part={p.part} prefix={p.prefix} />
            </HoverCard>
            <Neighbors part={p.part} id={p.prefix + p.part.id + "-list"} />
          </>
        )
        : link()}
    </View>
  );
}

/** The parts in a row. `prefix` keeps the IDs of a second path on the page apart. */
export function Path(p: { parts: PathPart[]; accent?: string; prefix?: string }) {
  const tone = toneScope();
  return (
    <View
      accessibilityLabel={t("Where you are")}
      style={[row, { flexShrink: 1, minWidth: 0, marginLeft: -7 }]}
    >
      <Each of={p.parts} key={(part) => part.id}>
        {(part, i) => (
          <View style={[row, { flexShrink: i() || p.parts.length === 1 ? 1 : 0, minWidth: 0 }]}>
            {i() ? <Icon name="right" size={12} color={ink.muted} /> : null}
            <Part part={part()} prefix={p.prefix ?? ""} accent={p.accent ?? tone().accent} />
          </View>
        )}
      </Each>
    </View>
  );
}

/** The left side of the bar under the top bar: a small picture and the path to the page. */
export function PathBar(p: {
  parts: PathPart[];
  art?: Art;
  shape?: "poster" | "square" | "round" | "wide";
  /** What the page adds, such as the episode that Play starts. */
  note?: string;
  children?: JSX.Element;
}) {
  const parts = () => compact() ? p.parts.slice(-1) : p.parts;
  const shape = p.shape ?? "poster";
  return (
    <View
      style={[row, {
        flex: 1,
        minWidth: 0,
        gap: 12,
        overflow: handheld() ? "hidden" : undefined,
      }]}
    >
      {p.art
        ? (
          <View
            style={{
              height: 36,
              aspectRatio: shape === "poster" ? 2 / 3 : shape === "wide" ? 16 / 9 : 1,
            }}
          >
            <ArtView src={p.art} radius={shape === "round" ? 18 : 5} stands />
          </View>
        )
        : null}
      <Path parts={parts()} prefix="bar-" />
      {p.note && !compact()
        ? (
          <Text style={[type.meta, { fontSize: 12, flexShrink: 1, numberOfLines: 1 }]}>
            {p.note}
          </Text>
        )
        : null}
    </View>
  );
}
