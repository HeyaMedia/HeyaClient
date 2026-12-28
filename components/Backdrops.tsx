// The backdrops of a movie or series, one at a time over the whole window.
import { computed, effect, keymap, Scroll, type ScrollRef, signal, untracked, View } from "nsh";
import { Dialog } from "nsh/base";
import { t } from "../i18n";
import { sized } from "../api/artwork";
import { request } from "../api/client";
import { current } from "../store";
import { center, handheld, ink, reduceMotion, rounding, row, width } from "../theme";
import { ArtView, Circle, Tap } from "./Controls";
import { onEscape } from "./Escape";
import { scrollGuard } from "./Layout";
import { live } from "../api/live";

// A page is built again when its title is read again, so the open viewer is
// kept here, for one visit to one title.
const viewer = signal<{ visit: object; id: string; at: number } | undefined>();

/** The pictures of a title: how many there are, how to open them, and the open viewer. */
export function useBackdrops(p: { id: string; title: string }) {
  const data = live(
    () => request("GET", "/v1/items/{id}/backdrops", { path: { id: p.id } }),
    () => 0,
  );
  const pictures = () => data.data()?.pictures ?? [];
  const visit = untracked(current);
  const open = computed(() => viewer()?.visit === visit && viewer()?.id === p.id);
  return {
    count: () => pictures().length,
    open: () => viewer.set({ visit, id: p.id, at: 0 }),
    view: (
      <>
        {open() && pictures().length
          ? <Gallery title={p.title} pictures={pictures()} close={() => viewer.set(undefined)} />
          : null}
      </>
    ),
  };
}

function Gallery(p: { title: string; pictures: string[]; close: () => void }) {
  const at = computed(() => viewer()?.at ?? 0);
  const show = (i: number) => viewer.update((v) => v && { ...v, at: i });
  const picture = computed(() => p.pictures[Math.min(at(), p.pictures.length - 1)]);
  const step = (by: number) => show((untracked(at) + by + p.pictures.length) % p.pictures.length);
  onEscape(p.close);
  keymap.bind(
    { left: () => step(-1), right: () => step(1) },
    { when: "notEditing", repeat: true, overFocused: "pointer" },
  );
  return (
    <Dialog
      open
      accessibilityLabel={t("Pictures of {title}", { title: p.title })}
      animation={reduceMotion() ? "none" : "fade"}
      closeOnEscape={false}
      closeOnBackdropPress
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropStyle={{ backgroundColor: ink.stage + "f2" }}
      style={{
        alignSelf: "center",
        marginVertical: "auto",
        width: width(),
        height: "100%",
        backgroundColor: ink.clear,
      }}
    >
      {untracked(handheld)
        ? <Pages pictures={p.pictures} at={at} show={show} />
        : (
          <View style={{ flex: 1, minHeight: 0, marginTop: 64, marginHorizontal: 76 }}>
            {/* The size that the thumbnail has, until the large one arrives. */}
            <ArtView transparent fit="contain" src={sized(picture(), 320)} />
            <ArtView transparent fit="contain" src={sized(picture(), 1920)} />
          </View>
        )}
      <View style={{ height: 104, justifyContent: "center" }}>
        <Scroll
          {...scrollGuard()}
          horizontal
          scrollbar={false}
          contentStyle={[row, {
            gap: 8,
            paddingHorizontal: 24,
            flexGrow: 1,
            justifyContent: "center",
          }]}
        >
          <Each of={p.pictures}>
            {(src, i) => (
              <Tap
                id={"backdrop-" + i()}
                label={t("Picture {value} of {pictures}", {
                  value: i() + 1,
                  pictures: p.pictures.length,
                })}
                selected={i() === at()}
                press={() => show(i())}
                style={{
                  width: 112,
                  height: 63,
                  ...rounding.button,
                  overflow: "hidden",
                  opacity: i() === at() ? 1 : 0.5,
                  borderWidth: 2,
                  borderColor: i() === at() ? ink.accent : ink.clear,
                }}
              >
                <ArtView src={sized(src(), 320)} />
              </Tap>
            )}
          </Each>
        </Scroll>
      </View>
      {untracked(handheld)
        ? null
        : ([["left", t("Previous picture"), -1], ["right", t("Next picture"), 1]] as const).map((
          [side, label, by],
        ) => (
          <View
            style={[center, {
              position: "absolute",
              top: 64,
              bottom: 104,
              [side]: 16,
              pointerEvents: "box-none",
            }]}
          >
            <Circle
              filled
              id={"backdrop-" + side}
              icon={side}
              label={label}
              press={() => step(by)}
            />
          </View>
        ))}
      <View style={{ position: "absolute", top: 14, right: 16 }}>
        <Circle
          filled
          id="close-backdrops"
          icon="close"
          label={t("Close the pictures")}
          press={p.close}
        />
      </View>
    </Dialog>
  );
}

/** On a phone a swipe turns the pictures, and each has the whole width. */
function Pages(p: { pictures: string[]; at: () => number; show: (i: number) => void }) {
  let list: ScrollRef | undefined;
  // The picture that the finger brought, so that showing it does not scroll again.
  let brought = untracked(p.at);
  effect(() => {
    const at = p.at();
    if (at === brought) return;
    brought = at;
    list?.scrollTo({ x: at * untracked(width), animated: !untracked(reduceMotion) });
  });
  return (
    <Scroll
      ref={(node) => (list = node)}
      testID="backdrop-pages"
      horizontal
      scrollbar={false}
      snapToInterval={width()}
      style={{ flex: 1, minHeight: 0, marginTop: 64 }}
      onScroll={(e) => {
        const at = Math.round(e.offset.x / untracked(width));
        if (Math.abs(e.offset.x - at * untracked(width)) > 2 || at === untracked(p.at)) return;
        brought = at;
        p.show(at);
      }}
    >
      <Each of={p.pictures}>
        {(src, i) => (
          <View style={{ width: width(), height: "100%" }}>
            <ArtView transparent fit="contain" src={sized(src(), 320)} />
            {Math.abs(i() - p.at()) <= 1
              ? <ArtView transparent fit="contain" src={sized(src(), 1920)} />
              : null}
          </View>
        )}
      </Each>
    </Scroll>
  );
}
