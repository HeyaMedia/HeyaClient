import { mount, signal, Text, View } from "nsh";
import { browse, type BrowseQuery } from "../api/catalog";
import { restore } from "../api/client";
import { Button } from "../components/Controls";
import { Toasts } from "../components/Toast";
import { TrackSelectionBar, useTrackSelection } from "../components/TrackSelection";
import type { Playable } from "../library";

// All songs, of which a list has loaded only the first ten and the last ten.
const query: BrowseQuery = { view: "library", group: "songs", sort: "title" };
function Screen() {
  const songs = signal<readonly Playable[]>([]);
  const claimed = signal<number | undefined>(undefined);
  void restore().then(() => browse({ ...query, limit: 100 })).then((page) =>
    songs.set(page.tracksOn("results"))
  );
  const near = (at: number) => at < 10 || at >= songs().length - 10;
  const selection = useTrackSelection(() => songs().filter((_, at) => near(at)), {
    query: () => query,
    complete: () => false,
    total: claimed,
    place: (id) => songs().findIndex((song) => song.id === id) + (claimed() ?? 0),
    loaded: (start, end) => end <= 10 ? songs().slice(start, end) : undefined,
  });
  const shift = { modifiers: { shift: true } } as Parameters<typeof selection.press>[1];
  const right = () => selection.selected().every((song, at) => song.id === songs()[at + 1]?.id);
  return (
    <View style={{ flex: 1 }}>
      <Text>{songs().length + " songs"}</Text>
      <Text>{right() ? "In order" : "Not in order"}</Text>
      <TrackSelectionBar selection={selection} />
      <Button id="second" label="Second" press={() => selection.press(songs()[1].id)} />
      <Button id="near" label="Near" press={() => selection.press(songs()[4].id, shift)} />
      <Button id="far" label="Far" press={() => selection.press(songs().at(-1)!.id, shift)} />
      <Button id="library" label="Library" press={() => claimed.set(367335)} />
      <Button id="all" label="All" press={() => void selection.selectAll()} />
      <Toasts />
    </View>
  );
}
mount(Screen);
