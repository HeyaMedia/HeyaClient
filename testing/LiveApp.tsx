// Two panels that read the server: one by news, one while work runs. A test writes the web socket.
import "./fakeSocket";
import { mount, signal, Text, View } from "nsh";
import { discovery, queues, sonic, storage } from "../api/admin";
import { restore } from "../api/client";
import { keepEvents } from "../api/events";
import { live, onNews, whileWork } from "../api/live";
import { Button } from "../components/Controls";

function Panel() {
  const news = live(discovery, onNews);
  const work = live(storage, whileWork(5000));
  const sent = live(queues, whileWork(5000));
  const kind = () => (sent.data() as unknown as { kind?: string } | undefined)?.kind ?? "read";
  return (
    <View>
      <Text>{"Panel " + (news.data() && work.data() && sent.data() ? "loaded" : "loading")}</Text>
      <Text>{"Queues " + kind()}</Text>
    </View>
  );
}
/** Two parts that read the same address. */
function Twice() {
  const kind = (n: number) => {
    const state = live(sonic, onNews);
    return () => n + " " + (state.data() as unknown as { kind?: string } | undefined)?.kind;
  };
  const one = kind(1), two = kind(2);
  return <Text>{one() + ", " + two()}</Text>;
}
function LiveApp() {
  const ready = signal(false);
  const open = signal(true);
  const twice = signal(false);
  keepEvents();
  void restore().then(() => ready.set(true));
  return (
    <View>
      {ready() && open() ? <Panel /> : null}
      {ready() && twice() ? <Twice /> : null}
      <Button id="twice" label="Twice" press={() => twice.update((on) => !on)} />
      <Button id="toggle" label="Panel" press={() => open.update((on) => !on)} />
    </View>
  );
}
mount(LiveApp);
