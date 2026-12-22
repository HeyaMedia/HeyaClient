// The backdrops of a movie or series, one at a time over the whole window.
import { computed, keymap, Scroll, signal, untracked, View } from "nsh";
import { Dialog } from "nsh/base";
import { sized } from "../api/artwork";
import { request } from "../api/client";
import { current } from "../store";
import { center, ink, radius, reduceMotion, row, width } from "../theme";
import { ArtView, Circle, Tap } from "./Controls";
import { onEscape } from "./Escape";
import { scrollGuard } from "./Layout";
import { live } from "../api/live";

// A page is built again when its title is read again, so the open viewer is
// kept here, for one visit to one title.
const viewer = signal<{ visit: object; id: string; at: number } | undefined>();

/** Shows nothing until the server lists more than the one the page has already. */
export function BackdropsButton(p: { id: string; title: string }) {
  const data = live(
    () => request("GET", "/v1/items/{id}/backdrops", { path: { id: p.id } }),
    () => 0,
  );
  const pictures = () => data.data()?.pictures ?? [];
  const visit = untracked(current);
  const open = computed(() => viewer()?.visit === visit && viewer()?.id === p.id);
  return (
    <>
      {pictures().length > 1
        ? (
          <Circle
            filled
            id="backdrops"
            icon="image"
            label={"Pictures of " + p.title}
            press={() => viewer.set({ visit, id: p.id, at: 0 })}
          />
        )
        : null}
      {open() && pictures().length
        ? <Gallery title={p.title} pictures={pictures()} close={() => viewer.set(undefined)} />
        : null}
    </>
  );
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
      accessibilityLabel={"Pictures of " + p.title}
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
      <View style={{ flex: 1, minHeight: 0, marginTop: 64, marginHorizontal: 76 }}>
        {/* The size that the thumbnail has, until the large one arrives. */}
        <ArtView transparent fit="contain" src={sized(picture(), 320)} />
        <ArtView transparent fit="contain" src={sized(picture(), 1920)} />
      </View>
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
                label={`Picture ${i() + 1} of ${p.pictures.length}`}
                selected={i() === at()}
                press={() => show(i())}
                style={{
                  width: 112,
                  height: 63,
                  borderRadius: radius.button,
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
      {([["left", "Previous picture", -1], ["right", "Next picture", 1]] as const).map((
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
          label="Close the pictures"
          press={p.close}
        />
      </View>
    </Dialog>
  );
}
