// The head of a playlist page, laid out as Hibiki lays it out: artwork over a
// backdrop, the actions, a strip of facts and a search field.
import { createAnimatedValue, type JSX, Text, View } from "nsh";
import { ArtTone, toneScope } from "../../components/ArtTone";
import { Input } from "nsh/base";
import { t } from "../../i18n";
import { useBackdrop } from "../../components/Backdrop";
import { Circle } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import type { Art } from "../../model";
import { compact, handheld, ink, inset, phoneCover, radius, row, type } from "../../theme";

const headHeight = () => handheld() ? 420 : compact() ? 260 : 380;
/** How wide the artwork of a playlist stands on its page. A phone gives it the middle of the page. */
export const heroArt = () => handheld() ? phoneCover() : compact() ? 104 : 224;
/**
 * The picture behind the head of a playlist: sharp when it is a wide one, else a blurred cover.
 * Returns what the list tells its scroll offset.
 */
export function usePlaylistBackdrop(
  wide: () => Art | undefined,
  cover: () => Art | undefined,
  start: number,
) {
  const y = createAnimatedValue(start);
  useBackdrop(() => wide() ?? cover(), {
    art: wide,
    y,
    end: headHeight,
    position: "50% 30%",
    shaded: true,
  });
  return y;
}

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
  art: JSX.Element;
  /** The buttons take their color from these pictures. */
  tone?: readonly (Art | null | undefined)[];
  actions: JSX.Element;
  facts: { label: string; value: string }[];
  query: string;
  /** What the search field looks through. The default is a playlist. */
  kind?: string;
  search: (text: string) => void;
}) {
  return (
    <ArtTone from={p.tone ?? []}>
      <PlaylistHead {...p} />
    </ArtTone>
  );
}

function PlaylistHead(p: Parameters<typeof PlaylistHero>[0]) {
  const tone = toneScope();
  return (
    <View style={{ gap: compact() ? 12 : 16, paddingBottom: 10 }}>
      <View style={{ minHeight: compact() ? 0 : headHeight(), justifyContent: "flex-end" }}>
        <View
          style={[row, {
            paddingHorizontal: inset(),
            paddingTop: compact() ? 24 : 60,
            paddingBottom: compact() ? 8 : 16,
            gap: compact() ? 16 : 28,
            alignItems: "flex-end",
            ...(handheld() && { flexDirection: "column", alignItems: "center", gap: 20 }),
          }]}
        >
          {p.art}
          <View
            style={handheld()
              ? { width: "100%", gap: 8, alignItems: "center" }
              : { flex: 1, minWidth: 0, gap: 10 }}
          >
            <Text style={[type.mono, { color: tone().accent }]}>{p.eyebrow}</Text>
            <Text
              role="header"
              style={[compact() ? type.page : type.display, {
                numberOfLines: 2,
                textAlign: handheld() ? "center" : undefined,
              }]}
            >
              {p.title}
            </Text>
            {p.about
              ? (
                <Text
                  style={[type.body, {
                    color: ink.text,
                    maxWidth: 720,
                    numberOfLines: 3,
                    textAlign: handheld() ? "center" : undefined,
                  }]}
                >
                  {p.about}
                </Text>
              )
              : null}
            {p.tags?.length
              ? (
                <Text testID="playlist-tag-line" style={[type.meta, { numberOfLines: 1 }]}>
                  {p.tags.map((item) => "#" + item).join("  ")}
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
            maxWidth: handheld() ? undefined : 340,
            height: handheld() ? 44 : 40,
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
            accessibilityLabel={t("Search in {title}", { title: p.title })}
            value={p.query}
            onChange={(e) => p.search(e.value.slice(0, 200))}
            placeholder={t("Search in {kind}", { kind: p.kind ?? t("playlist") })}
            style={{
              flex: 1,
              minWidth: 0,
              height: 38,
              fontSize: handheld() ? 16 : undefined,
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {p.query
            ? (
              <Circle
                id="playlist-search-clear"
                label={t("Clear search")}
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
  <View
    style={[row, {
      gap: 10,
      flexWrap: "wrap",
      paddingTop: 4,
      justifyContent: handheld() ? "center" : undefined,
    }]}
  >
    {p.children}
  </View>
);
