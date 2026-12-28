// The player's list of who is in the picture. The buttons are the moments of a test.
import { mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { KeepRights } from "../../api/rights";
import type { Playable } from "../../library";
import { OnScreenPanel } from "../../player/OnScreen";
import { position } from "../../store";

const film = { id: "film", title: "Alien", kind: "movie", server: { id: "film" } };
const item = { id: "film", title: "Alien", subtitle: "", duration: 100, video: film };

function OnScreenApp() {
  const ready = signal(false);
  void restore().finally(() => ready.set(true));
  return (
    <View style={{ flex: 1, backgroundColor: "#345", justifyContent: "flex-end" }}>
      <KeepRights />
      {ready()
        ? (
          <OnScreenPanel
            item={item as unknown as Playable}
            file="f1"
            chrome={() => ({})}
            below={() => 40}
          />
        )
        : null}
      <View style={{ flexDirection: "row" }}>
        <Each of={[5, 15, 25]} key={(s) => s}>
          {(s) => (
            <View testID={"at-" + s()} focusable onPress={() => position.set(s())}>
              <Text>{s()}</Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
mount(OnScreenApp);
