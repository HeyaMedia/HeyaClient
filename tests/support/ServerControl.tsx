import { mount, signal, Storage, View } from "nsh";
import { Window } from "nsh/desktop";

// The test runner has no network stack. This small NSH app uses the same
// live-network test option as Heya and returns the result through test storage.
function ServerControl() {
  const done = signal(false);
  void (async () => {
    let reply: unknown;
    try {
      const { url, body, timeout } = JSON.parse((await Storage.getItem("command"))!);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
      reply = { status: response.status, data: await response.json() };
    } catch (error) {
      reply = { error: String(error) };
    }
    await Storage.setItem("reply", JSON.stringify(reply));
    done.set(true);
  })();
  return (
    <Window id="main" title="Heya test control">
      <View
        style={{ flex: 1 }}
        testID={done() ? "server-control-done" : "server-control-pending"}
      />
    </Window>
  );
}

mount(ServerControl);
