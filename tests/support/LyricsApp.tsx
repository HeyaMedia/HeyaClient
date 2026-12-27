// The lyrics view alone, with buttons that move the player's clock.
import { mount, Storage, View } from "nsh";
import { restore } from "../../api/client";
import { Button } from "../../components/Controls";
import { Toasts } from "../../components/Toast";
import { Lyrics } from "../../player/Lyrics";
import { paused, position } from "../../store";
import { ink, row } from "../../theme";

function App(p: { bare: boolean }) {
  return (
    <View style={{ flex: 1, backgroundColor: ink.page, padding: 16, gap: 8 }}>
      <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
        <Button small id="hold" label="Pause" press={() => paused.update((v) => !v)} />
        {[0, 2.5, 5.5, 12, 16.5, 19, 22].map((s) => (
          <Button
            small
            id={"at-" + Math.floor(s)}
            label={s + " s"}
            press={() => position.set(s)}
          />
        ))}
      </View>
      <Lyrics id="song" large bare={p.bare} />
      <Toasts />
    </View>
  );
}

void restore().then(async () => {
  const bare = !!await Storage.getItem("test.bare");
  mount(() => <App bare={bare} />);
});
