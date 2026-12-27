// The app's menu alone: a short list, and a long one with a search.
import { mount, signal, Text, View } from "nsh";
import { MenuButton } from "../../components/Menu";
import { ink, type } from "../../theme";

const sound = signal("en");
const episode = signal("17");
mount(() => (
  <View style={{ flex: 1, padding: 40, gap: 20, backgroundColor: ink.page }}>
    <Text style={type.label}>{"Sound " + sound() + ", episode " + episode()}</Text>
    <MenuButton
      testID="sound"
      accessibilityLabel="Sound"
      items={[
        { id: "en", label: "English", note: "TrueHD · 5.1" },
        { id: "da", label: "Danish", note: "AAC · Stereo" },
        { id: "ja", label: "Japanese" },
      ].map((i) => ({ ...i, checked: i.id === sound() }))}
      onSelect={(e) => sound.set(e.id)}
    >
      <Text style={type.label}>Sound</Text>
    </MenuButton>
    <MenuButton
      testID="episodes"
      accessibilityLabel="Episodes"
      items={Array.from({ length: 24 }, (_, i) => ({
        id: String(i + 1),
        lead: "E" + String(i + 1).padStart(2, "0"),
        label: "Chapter " + (i + 1),
        checked: String(i + 1) === episode(),
      }))}
      onSelect={(e) => episode.set(e.id)}
    >
      <Text style={type.label}>Episodes</Text>
    </MenuButton>
  </View>
));
