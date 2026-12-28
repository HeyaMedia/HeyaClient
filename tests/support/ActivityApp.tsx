// The activity menu and the list it leads to. A test writes the web socket.
import "./fakeSocket";
import { mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { keepEvents } from "../../api/events";
import { DamagedSongs } from "../../pages/admin/DamagedSongs";
import { ServerActivity } from "../../shell/ServerActivity";
import { current } from "../../store";

function ActivityApp() {
  const ready = signal(false);
  keepEvents();
  void restore().then(() => ready.set(true));
  const page = () => current();
  return (
    <View style={{ width: 900, height: 900 }}>
      {ready() ? <ServerActivity /> : null}
      <Text>
        {"At " + (page().adminLibrary?.id ?? "") + " " + (page().views?.["library-tab"] ?? "")}
      </Text>
      {ready() ? <DamagedSongs library="a-1" /> : null}
    </View>
  );
}
mount(ActivityApp);
