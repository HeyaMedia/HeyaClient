import { computed } from "nsh";
import { t } from "../i18n";
import { Companion } from "./lofi/Companion";
import { lies, Room } from "./lofi/room";
import { coverShader, roomShader } from "./lofi/scene";
import { CoverPart } from "./scenes/Cover";
import { Scene, type SceneProps } from "./scenes/Scene";

/** A desk by the window on a rainy evening, with a cat. For long, calm hours. */
export function LofiRoom(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="lofi"
      label={t("Lo-fi room visualizer")}
      source={roomShader}
      begin={(start) => new Room(start)}
      layers={(scene) => {
        const room = computed(() => lies(scene.size().width / Math.max(1, scene.size().height)));
        return (
          <>
            <CoverPart
              scene={scene}
              source={coverShader}
              part={() => room().sleeve}
              width={640}
            />
            <CoverPart scene={scene} source={coverShader} part={() => room().label} width={240} />
            <Companion {...scene} />
          </>
        );
      }}
    />
  );
}
