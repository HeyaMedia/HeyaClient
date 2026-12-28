import { computed } from "nsh";
import { t } from "../i18n";
import { CoverPart } from "./scenes/Cover";
import { Scene, type SceneProps } from "./scenes/Scene";
import { Deck, papers } from "./vinyl/deck";
import { paperShader, vinylShader } from "./vinyl/scene";

/** A record player seen from near, with the cover of the song on the label and the sleeve. */
export function Vinyl(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="vinyl"
      label={t("Vinyl visualizer")}
      source={vinylShader}
      begin={(start) => new Deck(start)}
      layers={(scene) => {
        const parts = computed(() => papers(scene.size().width / scene.size().height));
        return (
          <>
            <CoverPart scene={scene} source={paperShader} part={() => parts()[0]} width={960} />
            <CoverPart scene={scene} source={paperShader} part={() => parts()[1]} width={640} />
          </>
        );
      }}
    />
  );
}
