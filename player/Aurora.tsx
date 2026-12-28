import { t } from "../i18n";
import { Night } from "./aurora/night";
import { auroraShader } from "./aurora/scene";
import { Scene, type SceneProps } from "./scenes/Scene";

/** Northern lights over a frozen lake. The best one for calm music. */
export function Aurora(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="aurora"
      label={t("Aurora visualizer")}
      source={auroraShader}
      begin={(start) => new Night(start)}
    />
  );
}
