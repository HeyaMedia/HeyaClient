import type { JSX } from "nsh";
import { t } from "../../i18n";
import { Aquarium } from "../Aquarium";
import { Aurora } from "../Aurora";
import { DeepSea } from "../DeepSea";
import { LofiRoom } from "../LofiRoom";
import { MainStage } from "../MainStage";
import { Matsuri } from "../Matsuri";
import { NeonDrive } from "../NeonDrive";
import { Train } from "../Train";
import { Vinyl } from "../Vinyl";
import type { SceneProps } from "./Scene";

/** The scenes among the visualizers, in the order of the strip. Add a new one here, and nowhere else. */
export const scenes = [
  { id: "matsuri", label: () => t("Matsuri"), view: (p) => <Matsuri {...p} /> },
  { id: "deepsea", label: () => t("Deep sea"), view: (p) => <DeepSea {...p} /> },
  { id: "aquarium", label: () => t("Aquarium"), view: (p) => <Aquarium {...p} /> },
  { id: "aurora", label: () => t("Aurora"), view: (p) => <Aurora {...p} /> },
  { id: "mainstage", label: () => t("Main stage"), view: (p) => <MainStage {...p} /> },
  { id: "vinyl", label: () => t("Vinyl"), view: (p) => <Vinyl {...p} /> },
  { id: "neon", label: () => t("Neon drive"), view: (p) => <NeonDrive {...p} /> },
  { id: "lofi", label: () => t("Lo-fi room"), view: (p) => <LofiRoom {...p} /> },
  { id: "train", label: () => t("Night train"), view: (p) => <Train {...p} /> },
] as const satisfies readonly {
  id: string;
  label: () => string;
  view: (p: SceneProps) => JSX.Element;
}[];

export type SceneId = (typeof scenes)[number]["id"];

export const sceneOf = (id: string) => scenes.find((scene) => scene.id === id);
