// A bar whose facts arrive anew while a menu is open, as they do from a server.
import { mount, signal, View } from "nsh";
import { PlayBar } from "../../components/PlayBar";

const round = signal(0);
const audio = signal("Japanese");
const timer = setInterval(() => {
  round.update((n) => n + 1);
  if (round() > 25) clearInterval(timer);
}, 60);
// The first answer knows the languages, the next one the tracks themselves.
const names = () => round() < 20 ? ["Japanese", "English"] : ["Japanese", "English", "Danish"];
mount(() => (
  <View style={{ flex: 1, paddingTop: 200 }}>
    <PlayBar
      cells={[{
        id: "bar-audio",
        label: "Audio",
        value: audio(),
        note: round() < 0 ? "" : "FLAC",
        items: names().map((x, i) => ({
          id: round() < 20 ? x : String(i),
          label: x,
          checked: x === audio(),
        })),
        choose: (id: string) => audio.set(names()[Number(id)] ?? id),
      }]}
    />
  </View>
));
