import { t } from "../i18n";
import { deepShader } from "./deepsea/scene";
import { Sea } from "./deepsea/sea";
import { Scene, type SceneProps } from "./scenes/Scene";

/** Jellyfish that swim on the beat, on a slow way down into the dark. */
export function DeepSea(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="deepsea"
      label={t("Deep sea visualizer")}
      source={deepShader}
      begin={(start) => new Sea(start)}
    />
  );
}
