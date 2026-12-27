import { gpuView, nativeComponent } from "nsh";

/** The GPU view that shows a session's frames. */
export const Surface = gpuView<{ session: number }>("heya-native/video", { props: ["session"] });
/** The view for bright pictures (HDR) above it. */
export const EdrSurface = nativeComponent<{ session: number }>("heya-native/edr", {
  props: ["session"],
});
