// The lyrics view alone, with buttons that move the player's clock.
import { mount, View } from "nsh";
import { restore } from "../api/client";
import { Button } from "../components/Controls";
import { Lyrics } from "../player/Lyrics";
import { paused, position } from "../store";
import { ink, row } from "../theme";

function App() {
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
      <Lyrics id="song" large />
    </View>
  );
}

void restore().then(() => mount(() => <App />));
