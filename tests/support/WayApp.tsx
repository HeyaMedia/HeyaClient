// The client's own requests and connection, and the way they take to the server.
import "./fakeSocket";
import { mount, signal, Text, untracked, View } from "nsh";
import { queues, scanAll, setMarkers } from "../../api/admin";
import { failure, link, request, restore, server, signIn, username, way } from "../../api/client";
import { keepEvents, onRevision } from "../../api/events";
import { KeepWay } from "../../api/way";
import { Button } from "../../components/Controls";
import { expanded } from "../../store";

/** Each connection carries the session, so the test sees where they go. */
const sockets = signal<string[]>([]);
const Fake = WebSocket as unknown as new () => object;
Object.assign(globalThis, {
  WebSocket: class extends Fake {
    constructor(url: string) {
      super();
      sockets.set([...untracked(sockets), url]);
    }
  },
});

function WayApp() {
  const said = signal("nothing");
  const gaps = signal(0);
  onRevision(({ gap }) => gap && gaps.update((n) => n + 1));
  keepEvents();
  void restore();
  let turn = 0;
  const run = (work: () => Promise<unknown>) => () =>
    void work().then(() => "fine", (e) => failure(e).code).then((end) =>
      said.set(++turn + " " + end)
    );
  const id = "44444444-4444-4444-8444-444444444444";
  return (
    <View>
      <KeepWay />
      <Text>{"way " + way()}</Text>
      <Text>{"name " + server() + " " + username()}</Text>
      <Text>{"link " + link()}</Text>
      <Text>{"said " + said()}</Text>
      <Text>{"gaps " + gaps()}</Text>
      <Text>{"sockets " + sockets().join(" ")}</Text>
      <Button id="get" label="Get" press={run(() => queues())} />
      <Button id="put" label="Put" press={run(() => setMarkers(true))} />
      <Button id="post" label="Post" press={run(() => scanAll())} />
      <Button
        id="delete"
        label="Delete"
        press={run(() => request("DELETE", "/v1/admin/sessions/{id}", { path: { id } }))}
      />
      <Button id="sign-in" label="Sign in" press={run(() => signIn(server(), "ada", "words"))} />
      <Button id="video" label="Video" press={() => expanded.update((on) => !on)} />
    </View>
  );
}
mount(WayApp);
