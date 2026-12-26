// Two panels that read the server: one by news, one while work runs. A test writes the web socket.
import "./fakeSocket";
import { mount, signal, Text, View } from "nsh";
import { discovery, storage } from "../api/admin";
import { restore } from "../api/client";
import { keepEvents } from "../api/events";
import { live, onNews, whileWork } from "../api/live";
import { Button } from "../components/Controls";

function Panel() {
  const news = live(discovery, onNews);
  const work = live(storage, whileWork(5000));
  return <Text>{"Panel " + (news.data() && work.data() ? "loaded" : "loading")}</Text>;
}
function LiveApp() {
  const ready = signal(false);
  const open = signal(true);
  keepEvents();
  void restore().then(() => ready.set(true));
  return (
    <View>
      {ready() && open() ? <Panel /> : null}
      <Button id="toggle" label="Panel" press={() => open.update((on) => !on)} />
    </View>
  );
}
mount(LiveApp);
