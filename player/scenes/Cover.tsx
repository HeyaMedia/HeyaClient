import { effect, Image, ShaderEffect, shadersAvailable, signal, untracked, View } from "nsh";
import { sized, useArt } from "../../api/artwork";
import { playing } from "../../store";
import { fill } from "../../theme";
import type { Layered, Living } from "./Scene";

/** A part of a scene, from 0 to 1 of its box. */
export type Part = { x: number; y: number; width: number; height: number };

/**
 * The cover of the song in one part of a scene. A shader over the whole box
 * cannot read pictures, so `source` draws just this part again, and finds the
 * cover with `sample_content`. It gets the values of the scene, and
 * `box: vec4f` with the part and `view: vec4f` with the shape of the whole box.
 */
export function CoverPart<Place extends Living>(p: {
  scene: Layered<Place>;
  source: string;
  part: () => Part;
  /** Points of the cover that are asked for. */
  width: number;
}) {
  const { it, tick, size, small } = p.scene;
  const src = useArt(() => sized(playing()?.image, small ? 160 : p.width));
  const shown = signal<ReturnType<typeof src>>(undefined);
  const settled = signal(0);
  // Without a cover, as before the first one has come, the scene shows its own colors.
  effect(() => {
    if (!src()) shown.set(undefined);
  });
  const loaded = () => {
    shown.set(untracked(src));
    // The shader looks at the picture again when what it draws changes, so that changes by a trace.
    setTimeout(() => settled.update((n) => n + 1), 120);
  };
  const place = () => {
    const { width, height } = size();
    const part = p.part();
    return {
      left: part.x * width,
      top: part.y * height,
      width: part.width * width,
      height: part.height * height,
    };
  };
  const uniforms = () => {
    tick();
    const part = p.part();
    const { width, height } = size();
    return {
      ...it.uniforms(),
      box: [part.x, part.y, part.width, part.height],
      view: [width / Math.max(1, height), 1, 0, 0],
    } as Parameters<typeof ShaderEffect>[0]["uniforms"];
  };
  if (!shadersAvailable()) return null;
  return (
    <ShaderEffect
      source={p.source}
      paused
      uniforms={uniforms()}
      style={[{ position: "absolute", pointerEvents: "none", opacity: shown() ? 1 : 0 }, place()]}
    >
      <View style={[fill, { overflow: "hidden", opacity: settled() % 2 ? 1 : 0.996 }]}>
        {src()
          ? <Image src={src()} onLoadEnd={loaded} style={[fill, { objectFit: "fill" }]} />
          : null}
      </View>
    </ShaderEffect>
  );
}
