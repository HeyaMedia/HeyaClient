import { t } from "../i18n";
import { Drive } from "./neon/drive";
import { neonShader } from "./neon/scene";
import { Scene, type SceneProps } from "./scenes/Scene";

/** A wet road through a neon city that grows out of the music. */
export function NeonDrive(p: SceneProps) {
  return (
    <Scene
      {...p}
      name="neon"
      label={t("Neon drive visualizer")}
      source={neonShader}
      begin={(start) => new Drive(start)}
    />
  );
}
