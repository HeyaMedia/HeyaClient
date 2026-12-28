import { t } from "../i18n";
import { aquariumShader } from "./aquarium/scene";
import { Tank } from "./aquarium/tank";
import { Scene, type SceneProps } from "./scenes/Scene";

/** Fish among plants and a small ruin, under a lamp that turns blue in the evening. */
export function Aquarium(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="aquarium"
      label={t("Aquarium visualizer")}
      source={aquariumShader}
      begin={(start) => new Tank(start)}
    />
  );
}
