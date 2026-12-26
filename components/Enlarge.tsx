// A poster, cover or portrait that opens in full over the page. A click
// anywhere, Escape or the close button puts it back.
import { signal, View } from "nsh";
import { Dialog } from "nsh/base";
import { t } from "../i18n";
import { sized } from "../api/artwork";
import type { Art } from "../model";
import { center, curve, fill, ink, reduceMotion, width } from "../theme";
import { ArtView, Circle, Tap } from "./Controls";
import { onEscape } from "./Escape";

export function Enlarge(
  p: { src?: Art; name: string; radius?: number; position?: string; fallback?: string },
) {
  const open = signal(false);
  const picture = () => (
    <ArtView src={p.src} radius={p.radius} position={p.position} fallback={p.fallback} stands />
  );
  return (
    <>
      {p.src
        ? (
          <Tap
            id="enlarge-art"
            label={t("Show the picture of {name} in full", { name: p.name })}
            press={() => open.set(true)}
            style={[fill, { borderRadius: p.radius, borderCurve: curve() }]}
          >
            {picture()}
          </Tap>
        )
        : picture()}
      {open() ? <FullArt src={p.src!} name={p.name} close={() => open.set(false)} /> : null}
    </>
  );
}

function FullArt(p: { src: Art; name: string; close: () => void }) {
  onEscape(p.close);
  return (
    <Dialog
      open
      accessibilityLabel={t("Picture of {name}", { name: p.name })}
      animation={reduceMotion() ? "none" : "fade"}
      closeOnEscape={false}
      closeOnBackdropPress
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropStyle={{ backgroundColor: ink.stage + "e6" }}
      style={{
        alignSelf: "center",
        marginVertical: "auto",
        width: width(),
        height: "100%",
        backgroundColor: ink.clear,
      }}
    >
      <Tap
        label={t("Close the picture")}
        press={p.close}
        hover={{ backgroundColor: ink.clear }}
        style={[fill, center, { margin: 28 }]}
      >
        {/* The size the page already has, until the large one arrives. */}
        <ArtView transparent fit="contain" src={p.src} />
        <ArtView transparent fit="contain" src={sized(p.src, 1920) ?? undefined} />
      </Tap>
      <View style={{ position: "absolute", top: 20, right: 20 }}>
        <Circle filled id="close-art" icon="close" label={t("Close the picture")} press={p.close} />
      </View>
    </Dialog>
  );
}
