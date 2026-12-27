// Two panels that read the server: one by news, one while work runs. A test writes the web socket.
import "./fakeSocket";
import { mount, signal, Text, View } from "nsh";
import { database, discovery, queues, sonic, storage } from "../../api/admin";
import { restore } from "../../api/client";
import { keepEvents, onRevision } from "../../api/events";
import { live, onNews, whileWork } from "../../api/live";
import { Button } from "../../components/Controls";
import { MatchQueue } from "../../pages/admin/MatchQueue";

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
/** Reads each second while the answer says that work runs. */
function Upkeep() {
  const kind = () => (state.data() as unknown as { kind?: string } | undefined)?.kind;
  const state = live(database, (): number => kind() === "running" ? 2000 : onNews());
  return <Text>{"Upkeep " + kind()}</Text>;
}
function LiveApp() {
  const ready = signal(false);
  const open = signal(true);
  const twice = signal(false);
  const upkeep = signal(false);
  const review = signal(false);
  /** How often the pages with titles were told to read again. */
  const gaps = signal(0);
  onRevision(({ gap }) => gap && gaps.update((n) => n + 1));
  keepEvents();
  void restore().then(() => ready.set(true));
  return (
    <View>
      {ready() && open() ? <Panel /> : null}
      {ready() && twice() ? <Twice /> : null}
      {ready() && upkeep() ? <Upkeep /> : null}
      {ready() && review() ? <MatchQueue library="a-1" name="Films" open={() => {}} /> : null}
      <Button id="review" label="Review" press={() => review.update((on) => !on)} />
      <Button id="upkeep" label="Upkeep" press={() => upkeep.update((on) => !on)} />
      <Text>{"Titles read again " + gaps()}</Text>
      <Button id="twice" label="Twice" press={() => twice.update((on) => !on)} />
      <Button id="toggle" label="Panel" press={() => open.update((on) => !on)} />
    </View>
  );
}
mount(LiveApp);
