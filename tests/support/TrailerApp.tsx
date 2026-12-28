import { mount, signal, View } from "nsh";
import { restore } from "../../api/client";
import { BannerTrailer, type Trailer, TrailerSound } from "../../components/BannerTrailer";
import type { Playable } from "../../library";
import { paused, queue } from "../../store";
import { Button } from "../../components/Controls";

// The banner's trailer with a player that does what the test presses.
const title = signal(1);
const hidden = signal(false);
const shown = signal(false);
void restore().then(() => shown.set(true));
const player = signal<Trailer | null>(null);
const press = (label: string, run: () => void) => <Button id={label} label={label} press={run} />;

mount(() => (
  <View style={{ flex: 1 }}>
    <View testID="banner" style={{ height: 300 }}>
      {shown()
        ? (
          <BannerTrailer
            trailer={{ id: "clip-" + title(), duration_ms: 90_000 }}
            hidden={hidden()}
            player={(parts) => {
              player.set(parts);
              return (
                <View
                  testID={"from-" + parts.from + (parts.still() ? "-still" : "-moves")}
                  style={{ width: 200, height: 200, marginTop: 200, marginLeft: 200 }}
                />
              );
            }}
          />
        )
        : null}
    </View>
    <TrailerSound />
    {press("next", () => title.update((n) => n + 1))}
    {press("scroll", () => hidden.update((v) => !v))}
    {press("leave", () => shown.update((v) => !v))}
    {press("time-1", () => player()?.at(1))}
    {press("time-20", () => player()?.at(20))}
    {press("music", () => {
      queue.set([{ id: "song", title: "Night Ferry" } as Playable]);
      paused.set(false);
    })}
    {press("end", () => player()?.over())}
    {press("fail", () => player()?.failed("the file is broken"))}
  </View>
));
