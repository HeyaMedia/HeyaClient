import { t } from "../i18n";
import { Evening } from "./matsuri/evening";
import { matsuriShader } from "./matsuri/scene";
import { Scene, type SceneProps } from "./scenes/Scene";

/** The festival: stalls, people and lanterns under fireworks that the music sets off. */
export function Matsuri(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="matsuri"
      label={t("Matsuri visualizer")}
      source={matsuriShader}
      begin={(start) => new Evening(start)}
    />
  );
}
