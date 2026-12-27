import { cleanup, computed, signal, Text, View } from "nsh";
import { t } from "../i18n";
import {
  cardWidth,
  center,
  columns,
  compact,
  curve,
  gap,
  ink,
  inset,
  radius,
  roomWidth,
  row,
  tileWidth,
  type,
} from "../theme";
import { Button } from "./Controls";
import { heroPosterWidth } from "./Hero";
import { Heading } from "./Layout";
import { Retry } from "./Retry";

/** A quiet shape in place of content that is on the way. */
export function Block(
  p: {
    width?: number | `${number}%`;
    height?: number;
    aspectRatio?: number;
    radius?: number;
    raised?: boolean;
  },
) {
  return (
    <View
      style={{
        width: p.width,
        height: p.height,
        aspectRatio: p.aspectRatio,
        borderRadius: p.radius ?? radius.button,
        borderCurve: curve(),
        backgroundColor: p.raised ? ink.raised : ink.surface,
      }}
    />
  );
}

function PosterSkeleton(
  p: { width: number; square?: boolean; wide?: boolean; rail?: boolean },
) {
  return (
    <View style={{ width: p.width, gap: 10, flexShrink: p.rail ? 0 : undefined }}>
      <Block
        width="100%"
        aspectRatio={p.square ? 1 : p.wide ? 16 / 9 : 2 / 3}
        radius={radius.art}
      />
      <Block width={p.rail ? "74%" : "78%"} height={14} radius={5} raised />
      <Block width={p.rail ? "46%" : "48%"} height={11} radius={5} />
    </View>
  );
}

function PosterGridSkeleton(p: { columns?: number; tileWidth?: number; square?: boolean }) {
  const cols = () => p.columns ?? columns(roomWidth() - inset() * 2, compact() ? 136 : 164);
  const size = () => p.tileWidth ?? tileWidth(roomWidth() - inset() * 2, cols());
  const count = () => Math.max(2, cols() * 2);
  return (
    <View
      testID="skeleton-grid"
      accessible
      accessibilityLabel={t("Loading titles")}
      accessibilityState={{ busy: true }}
      style={[
        row,
        {
          flexWrap: "wrap",
          columnGap: gap(),
          rowGap: 26,
          paddingHorizontal: inset(),
          paddingTop: 21,
          paddingBottom: 46,
          alignItems: "flex-start",
        },
      ]}
    >
      <Each of={Array.from({ length: count() }, (_, i) => i)}>
        {() => <PosterSkeleton width={size()} square={p.square} />}
      </Each>
    </View>
  );
}

/** `title` and `tile` stand in for a known row, so its titles arrive in place. */
function RailSkeleton(
  p: { square?: boolean; wide?: boolean; title?: string; tile?: number },
) {
  const size = () => p.tile ?? cardWidth(roomWidth(), p.square);
  return (
    <View
      testID="skeleton-rail"
      accessible
      accessibilityLabel={p.title ? t("Loading {title}", { title: p.title }) : t("Loading shelf")}
      accessibilityState={{ busy: true }}
      style={p.title
        ? { paddingHorizontal: inset(), marginTop: compact() ? 14 : 20, gap: 7 }
        : { paddingHorizontal: inset(), paddingTop: 22, gap: 14 }}
    >
      {p.title
        ? (
          <View style={[row, { minHeight: 45 }]}>
            <Heading title={p.title} mono />
          </View>
        )
        : <Block width={180} height={16} radius={5} raised />}
      <View style={[row, { gap: gap(), overflow: "hidden", alignItems: "flex-start" }]}>
        <Each of={[0, 1, 2, 3, 4, 5, 6, 7]}>
          {() => <PosterSkeleton width={size()} square={p.square} wide={p.wide} rail />}
        </Each>
      </View>
    </View>
  );
}

/** A row under its title while its items are on their way, or why they did not come. */
export function RailPart(p: {
  id: string;
  title: string;
  problem?: string;
  retry: () => void;
  square?: boolean;
  wide?: boolean;
  tile?: number;
  available?: number;
}) {
  const failed = computed(() => !!p.problem);
  return (
    <>
      {failed()
        ? (
          <View
            style={{ paddingHorizontal: inset(), marginTop: compact() ? 14 : 20, gap: 7 }}
          >
            <View style={[row, { minHeight: 45 }]}>
              <Heading title={p.title} mono />
            </View>
            <View style={[row, { gap: 16, flexWrap: "wrap" }]}>
              <Text style={type.meta}>{p.problem}</Text>
              <Retry small id={"retry-" + p.id} label={t("Try again")} press={p.retry} />
            </View>
          </View>
        )
        : (
          <RailSkeleton
            title={p.title}
            square={p.square}
            wide={p.wide}
            tile={p.tile ?? cardWidth(p.available ?? roomWidth(), p.square)}
          />
        )}
    </>
  );
}

function EpisodeRowsSkeleton() {
  return (
    <View
      testID="skeleton-episodes"
      accessible
      accessibilityLabel={t("Loading episodes")}
      accessibilityState={{ busy: true }}
      style={{ paddingHorizontal: inset(), paddingTop: 12 }}
    >
      <Each of={[0, 1, 2, 3, 4]}>
        {(i) => (
          <View
            style={[
              row,
              {
                gap: compact() ? 12 : 16,
                paddingVertical: 14,
                paddingHorizontal: 8,
                borderTopWidth: i() ? 1 : 0,
                borderColor: ink.rule,
                alignItems: "center",
              },
            ]}
          >
            {!compact() ? <Block width={34} height={22} radius={5} /> : null}
            <Block width={compact() ? 96 : 184} aspectRatio={16 / 9} radius={radius.art} />
            <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
              <Block width="62%" height={16} radius={5} raised />
              <Block width="38%" height={12} radius={5} />
              {!compact() ? <Block width="88%" height={12} radius={5} /> : null}
            </View>
            <Block width={44} height={44} radius={radius.round} />
          </View>
        )}
      </Each>
    </View>
  );
}

function HeroSkeleton() {
  return (
    <View
      testID="skeleton-hero"
      accessible
      accessibilityLabel={t("Loading details")}
      accessibilityState={{ busy: true }}
      style={{ flex: 1 }}
    >
      <View
        style={{
          paddingHorizontal: inset(),
          paddingTop: compact() ? 40 : 120,
          paddingBottom: 29,
          flexDirection: compact() ? "column" : "row",
          alignItems: compact() ? "flex-start" : "flex-end",
          gap: compact() ? 20 : 34,
        }}
      >
        <Block
          width={compact() ? 132 : heroPosterWidth()}
          aspectRatio={2 / 3}
          radius={radius.card}
        />
        <View style={{ flex: 1, width: "100%", gap: 14, maxWidth: 640 }}>
          <Block width={140} height={12} radius={5} />
          <Block width="70%" height={compact() ? 32 : 44} radius={8} raised />
          <Block width="45%" height={14} radius={5} />
          <Block width="94%" height={14} radius={5} />
          <Block width="80%" height={14} radius={5} />
          <Block width={148} height={46} radius={radius.button} raised />
        </View>
      </View>
      <View
        style={[row, {
          gap: 18,
          paddingHorizontal: inset(),
          paddingVertical: 16,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Each of={[0, 1, 2]}>
          {() => (
            <View style={{ width: 120, gap: 6 }}>
              <Block width={64} height={10} radius={4} />
              <Block width={88} height={20} radius={5} raised />
            </View>
          )}
        </Each>
      </View>
      <PosterGridSkeleton />
    </View>
  );
}

export function BrowseLoadState(p: {
  state: { problem: () => string; retry: () => void };
  kind: "grid" | "rail" | "hero" | "episodes";
  columns?: number;
  tileWidth?: number;
  square?: boolean;
}) {
  const delayed = signal(false);
  const late = signal(false);
  const timer = setTimeout(() => delayed.set(true), 150);
  const patience = setTimeout(() => late.set(true), 10_000);
  cleanup(() => {
    clearTimeout(timer);
    clearTimeout(patience);
  });
  return (
    <>
      {late() && !p.state.problem()
        ? (
          <View
            testID="browse-late"
            style={[row, {
              gap: 14,
              flexWrap: "wrap",
              paddingHorizontal: inset(),
              paddingTop: 22,
            }]}
          >
            <Text style={type.body}>
              {t("The server takes long to answer. Heya keeps waiting.")}
            </Text>
            <Button small id="browse-late-retry" label={t("Ask again")} press={p.state.retry} />
          </View>
        )
        : null}
      {p.state.problem()
        ? (
          <View style={[center, { flex: 1, padding: 24, gap: 14 }]}>
            <Text style={[type.body, { textAlign: "center" }]}>{p.state.problem()}</Text>
            <Retry id="browse-retry" label={t("Try again")} press={p.state.retry} />
          </View>
        )
        : !delayed()
        ? <View style={{ flex: 1 }} />
        : p.kind === "rail"
        ? <RailSkeleton square={p.square} />
        : p.kind === "hero"
        ? <HeroSkeleton />
        : p.kind === "episodes"
        ? <EpisodeRowsSkeleton />
        : <PosterGridSkeleton columns={p.columns} tileWidth={p.tileWidth} square={p.square} />}
    </>
  );
}
