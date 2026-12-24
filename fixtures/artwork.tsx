import { mount, Text, View } from "nsh";
import { useArt } from "../api/artwork";
import { restore, signOut } from "../api/client";

// A test-only screen for ArtworkCache.test.tsx: a versioned and an
// unversioned poster that report when their picture is ready, and sign-out.

const versioned =
  "/v1/items/7b1d1c1e-0000-4000-8000-0000000000a1/artwork/poster?w=320&v=0123456789ab";
const portrait =
  "/v1/people/7b1d1c1e-0000-4000-8000-0000000000a3/artwork/portrait?w=320&v=0123456789ab";
const cover = "/v1/pictures/artwork/cover?w=480&v=4f2a8e8eb2d1&pick=4f2a8e8eb2d1";
const plain = "/v1/items/7b1d1c1e-0000-4000-8000-0000000000a2/artwork/poster?w=320";

function Poster(p: { id: string; path: string }) {
  const url = useArt(() => p.path);
  return <Text testID={p.id + (url() ? "-ready" : "-loading")}>{p.id}</Text>;
}

function Screen() {
  return (
    <View>
      <Poster id="versioned" path={versioned} />
      <Poster id="portrait" path={portrait} />
      <Poster id="cover" path={cover} />
      <Poster id="plain" path={plain} />
      <View testID="sign-out" role="button" onPress={() => void signOut()}>
        <Text>Sign out</Text>
      </View>
    </View>
  );
}

void restore().then(() => mount(Screen));
