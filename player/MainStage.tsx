import { t } from "../i18n";
import { Concert, screens } from "./mainstage/concert";
import { screenShader, stageShader } from "./mainstage/scene";
import { CoverPart } from "./scenes/Cover";
import { Scene, type SceneProps } from "./scenes/Scene";

/** In the crowd before a festival stage, with the cover of the song on its screens. */
export function MainStage(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="mainstage"
      label={t("Main stage visualizer")}
      source={stageShader}
      begin={(start) => new Concert(start)}
      layers={(scene) => (
        <>
          {[0, 1, 2].map((i) => (
            <CoverPart
              scene={scene}
              source={screenShader}
              part={() => screens(scene.size().width / scene.size().height)[i]}
              width={i ? 320 : 640}
            />
          ))}
        </>
      )}
    />
  );
}
