// Where a page is: TV > show > season > episode. It stands above the title, and in the
// bar that shows once the title has scrolled away. A part with neighbors lists them when
// the pointer rests on it, and behind its arrow for the keyboard and touch.
import { computed, type JSX, Scroll, Text, View } from "nsh";
import { HoverCard, MenuButton } from "nsh/base";
import type { Art } from "../model";
import { center, compact, ink, radius, ring, row, type } from "../theme";
import { ArtView, Tap } from "./Controls";
import { Icon } from "./Icon";

export interface PathPlace {
  id: string;
  label: string;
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

/** The neighbors of a part as a menu behind a small arrow. */
export function Neighbors(p: { part: PathPart; id: string; size?: number; color?: string }) {
  return (
    <MenuButton
      testID={p.id}
      accessibilityLabel={"Choose another " + (p.part.what ?? "page")}
      items={p.part.places!.map((i) => ({ id: i.id, label: i.label, checked: !!i.current }))}
      onSelect={(e) => p.part.choose?.(e.id)}
      style={[center, { width: 28, height: 28, borderRadius: radius.button }]}
      hoverStyle={{ backgroundColor: ink.hover }}
      focusVisibleStyle={ring()}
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
      <View style={{ padding: 6, minWidth: 190, maxWidth: 380 }}>
        <Each of={p.part.places!} key={(i) => i.id}>
          {(place) => (
            <Tap
              id={p.prefix + "place-" + place().id}
              label={place().label}
              selected={!!place().current}
              press={() => p.part.choose?.(place().id)}
              hover={{ backgroundColor: ink.hover }}
              style={{
                minHeight: 36,
                justifyContent: "center",
                paddingHorizontal: 12,
                borderRadius: radius.button,
                backgroundColor: place().current ? ink.selected : ink.clear,
              }}
            >
              <Text
                style={[type.label, {
                  fontSize: 13,
                  numberOfLines: 1,
                  color: place().current ? ink.accent : ink.text,
                }]}
              >
                {place().label}
              </Text>
            </Tap>
          )}
        </Each>
      </View>
    </Scroll>
  );
}

function Part(p: { part: PathPart; prefix: string; accent?: string }) {
  const listed = computed(() => many(p.part));
  const linked = computed(() => !!p.part.open);
  const link = () =>
    linked()
      ? (
        <Tap
          id={p.prefix + p.part.id}
          label={"Go to " + p.part.label}
          press={() => p.part.open?.()}
          hover={{ backgroundColor: ink.hover }}
          style={{
            flexShrink: 1,
            minHeight: 32,
            justifyContent: "center",
            paddingHorizontal: 7,
            borderRadius: radius.button,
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
              popupStyle={{
                backgroundColor: ink.surface,
                borderWidth: 1,
                borderColor: ink.rule,
                borderRadius: radius.card,
                overflow: "hidden",
              }}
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
  return (
    <View
      accessibilityLabel="Where you are"
      style={[row, { flexShrink: 1, minWidth: 0, marginLeft: -7 }]}
    >
      <Each of={p.parts} key={(part) => part.id}>
        {(part, i) => (
          <View style={[row, { flexShrink: i() ? 1 : 0, minWidth: 0 }]}>
            {i() ? <Icon name="right" size={12} color={ink.muted} /> : null}
            <Part part={part()} prefix={p.prefix ?? ""} accent={p.accent} />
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
    <View style={[row, { flex: 1, minWidth: 0, gap: 12 }]}>
      {p.art
        ? (
          <View
            style={{
              height: 36,
              aspectRatio: shape === "poster" ? 2 / 3 : shape === "wide" ? 16 / 9 : 1,
            }}
          >
            <ArtView src={p.art} radius={shape === "round" ? 18 : 5} />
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
