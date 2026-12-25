// The head of a playlist page, laid out as Hibiki lays it out: artwork over a
// backdrop, the actions, a strip of facts and a search field.
import { Image, type JSX, Text, View } from "nsh";
import { Input } from "nsh/base";
import { useArt } from "../../api/artwork";
import { Circle } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import type { Art } from "../../model";
import { ambient } from "../../store";
import { compact, fill, ink, inset, radius, reduceTransparency, row, type } from "../../theme";

/** "6 hr 53 min" */
export const spoken = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return [
    hours ? hours.toLocaleString() + " hr" : "",
    minutes % 60 || !hours ? (minutes % 60) + " min" : "",
  ].filter(
    Boolean,
  ).join(" ");
};

// The picture fades into the page's own backdrop.
const faded = "linear-gradient(to bottom, #000000 0%, #000000d9 45%, #00000000 100%)";

/** Labels over large values, between two rules. */
export function FactStrip(p: { facts: { label: string; value: string }[]; id?: string }) {
  return (
    <View
      testID={p.id}
      style={[row, {
        flexWrap: "wrap",
        marginHorizontal: inset(),
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <Each of={p.facts} key={(fact) => fact.label}>
        {(fact, index) => (
          <View
            style={{
              flexGrow: 1,
              flexBasis: compact() ? "45%" : 0,
              gap: 5,
              paddingVertical: 14,
              paddingLeft: index() && !compact() ? 20 : 0,
              borderLeftWidth: index() && !compact() ? 1 : 0,
              borderColor: ink.rule,
            }}
          >
            <Text style={[type.mono, { fontSize: 10 }]}>{fact().label}</Text>
            <Text style={[type.section, { numberOfLines: 1 }]}>{fact().value}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

export function PlaylistHero(p: {
  title: string;
  eyebrow: string;
  about?: string;
  tags?: string[];
  /** A wide picture, shown sharp. */
  backdrop?: Art;
  /** A cover to blur where there is no backdrop. */
  cover?: Art;
  art: JSX.Element;
  actions: JSX.Element;
  facts: { label: string; value: string }[];
  query: string;
  /** What the search field looks through. The default is a playlist. */
  kind?: string;
  search: (text: string) => void;
}) {
  const wide = useArt(() => p.backdrop);
  const cover = useArt(() => p.cover);
  return (
    <View style={{ gap: compact() ? 12 : 16, paddingBottom: 10 }}>
      <View style={{ minHeight: compact() ? 0 : 380, justifyContent: "flex-end" }}>
        {ambient() && !reduceTransparency() && (wide() || cover())
          ? (
            <View style={[fill, { overflow: "hidden", pointerEvents: "none", maskImage: faded }]}>
              <Image
                src={wide() || cover()}
                blurRadius={wide() ? 0 : 34}
                style={[fill, { objectFit: "cover", objectPosition: "50% 30%", opacity: 0.6 }]}
              />
            </View>
          )
          : null}
        <View
          style={[row, {
            paddingHorizontal: inset(),
            paddingTop: compact() ? 24 : 60,
            paddingBottom: compact() ? 8 : 16,
            gap: compact() ? 16 : 28,
            alignItems: "flex-end",
          }]}
        >
          {p.art}
          <View style={{ flex: 1, minWidth: 0, gap: 10 }}>
            <Text style={[type.mono, { color: ink.accent }]}>{p.eyebrow}</Text>
            <Text
              role="header"
              style={[compact() ? type.page : type.display, { numberOfLines: 2 }]}
            >
              {p.title}
            </Text>
            {p.about
              ? (
                <Text style={[type.body, { color: ink.text, maxWidth: 720, numberOfLines: 3 }]}>
                  {p.about}
                </Text>
              )
              : null}
            {p.tags?.length
              ? (
                <Text testID="playlist-tag-line" style={[type.meta, { numberOfLines: 1 }]}>
                  {p.tags.map((t) => "#" + t).join("  ")}
                </Text>
              )
              : null}
            {compact() ? null : <Buttons>{p.actions}</Buttons>}
          </View>
        </View>
        {compact()
          ? (
            <View style={{ paddingHorizontal: inset() }}>
              <Buttons>{p.actions}</Buttons>
            </View>
          )
          : null}
      </View>
      <FactStrip id="playlist-facts" facts={p.facts} />
      <View style={[row, { paddingHorizontal: inset() }]}>
        <View
          style={[row, {
            flex: 1,
            maxWidth: 340,
            height: 40,
            gap: 8,
            paddingLeft: 13,
            borderRadius: radius.round,
            borderWidth: 1,
            borderColor: ink.rule,
          }]}
        >
          <Icon name="search" size={15} color={ink.muted} />
          <Input
            testID="playlist-search"
            accessibilityLabel={"Search in " + p.title}
            value={p.query}
            onChange={(e) => p.search(e.value.slice(0, 200))}
            placeholder={"Search in " + (p.kind ?? "playlist")}
            style={{
              flex: 1,
              minWidth: 0,
              height: 38,
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {p.query
            ? (
              <Circle
                id="playlist-search-clear"
                label="Clear search"
                icon="close"
                size={14}
                press={() => p.search("")}
              />
            )
            : null}
        </View>
      </View>
    </View>
  );
}

const Buttons = (p: { children: JSX.Element }) => (
  <View style={[row, { gap: 10, flexWrap: "wrap", paddingTop: 4 }]}>{p.children}</View>
);
