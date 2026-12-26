// The playbar and the queue take their color from the cover of what plays.
import type { JSX } from "nsh";
import { ArtTone } from "../components/ArtTone";
import { now } from "./controls";

/** Controls inside take the color of the cover that plays, else of its artist, else of the theme. */
export function PlayingTone(p: { children: JSX.Element }) {
  return (
    <ArtTone
      from={[now().image, now().album?.cover, now().artist?.portrait, now().artist?.backdrop]}
    >
      {p.children}
    </ArtTone>
  );
}
