// An app that finds two devices and tells the server, without the real network.
import { mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { finder, lookForDevices, watchForDevices } from "../../api/nearby";
import { ink } from "../../theme";

const device = (key: string, video: boolean, kind = video ? "cast" : "airplay") => ({
  kind,
  key,
  name: key,
  model: "A model",
  address: "192.168.1.9",
  port: 8009,
  video,
});
finder.available = () => true;
finder.scan = undefined;
finder.players = () =>
  Promise.resolve([
    device("Den", true),
    device("Kitchen", false),
    device("Hallway", true, "airplay"),
  ]);

mount(() => {
  void restore();
  const finished = signal(false);
  const closed = signal(false);
  let stop: (() => void) | undefined;
  let later: (() => void) | undefined;
  const first = { devices: [device("Den", true)], ready: false, denied: false };
  const last = {
    devices: [...first.devices, device("Hallway", true, "airplay")],
    ready: true,
    denied: false,
  };
  function watch() {
    let count = 0;
    let cancel = () => {};
    finder.scan = () => ({
      next() {
        if (count++ === 0) return Promise.resolve(first);
        return new Promise((resolve) => {
          later = () => resolve(last);
          cancel = () => resolve(null);
        });
      },
      dispose() {
        cancel();
        closed.set(true);
      },
    });
    stop = watchForDevices(() => finished.set(true));
  }
  return (
    <View style={{ flex: 1, backgroundColor: ink.page }}>
      <View testID="look" focusable onPress={() => void lookForDevices(true)}>
        <Text>Look</Text>
      </View>
      <View testID="watch" focusable onPress={watch}>
        <Text>Watch</Text>
      </View>
      <View testID="discovered" focusable onPress={() => later?.()}>
        <Text>Discovered</Text>
      </View>
      <View testID="stop-watch" focusable onPress={() => stop?.()}>
        <Text>Stop</Text>
      </View>
      {finished() ? <Text>First search finished</Text> : null}
      {closed() ? <Text>Search closed</Text> : null}
      <View testID="report" focusable onPress={() => void lookForDevices()}>
        <Text>Report</Text>
      </View>
    </View>
  );
});
