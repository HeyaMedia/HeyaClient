import { t } from "../i18n";
import { Scene, type SceneProps } from "./scenes/Scene";
import { Journey } from "./train/journey";
import { trainShader } from "./train/scene";
import { Traveller } from "./train/Traveller";

/** A seat by the window of a train that rides through the days and the seasons. */
export function Train(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="train"
      label={t("Night train visualizer")}
      source={trainShader}
      begin={(start) => new Journey(start)}
      layers={(scene) => <Traveller {...scene} />}
    />
  );
}
