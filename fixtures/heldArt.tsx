import { effect, mount, signal, Text, View } from "nsh";
import { holdArt, useArt } from "../api/artwork";
import { restore } from "../api/client";

// A test-only screen for ArtworkCache.test.tsx: one picture that stays in memory and one
// that does not, and a page of many others that takes their place.

const path = (n: number) =>
  "/v1/items/7b1d1c1e-0000-4000-8000-" + String(n).padStart(12, "0") + "/artwork/poster?w=320";
const page = signal<"two" | "many">("two");
const firsts = signal("");

function Poster(p: { n: number }) {
  const url = useArt(() => path(p.n));
  // What the first frame of the page has.
  if (p.n < 2) firsts.update((all) => all + p.n + (url() ? "+" : "-"));
  return <Text>{p.n + (url() ? " ready" : " loading")}</Text>;
}

function Screen() {
  return (
    <View>
      <Text>{firsts()}</Text>
      <View testID="turn" role="button" onPress={() => page.set(page() === "two" ? "many" : "two")}>
        <Text>Turn</Text>
      </View>
      <View>
        {page() === "two"
          ? (
            <View>
              <Poster n={0} />
              <Poster n={1} />
            </View>
          )
          : <View>{Array.from({ length: 300 }, (_, i) => <Poster n={i + 2} />)}</View>}
      </View>
    </View>
  );
}

void restore().then(() => {
  effect(() => holdArt([path(0), null, "https://example.org/a.png"]));
  mount(Screen);
});
