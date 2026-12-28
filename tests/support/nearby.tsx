// An app that finds two devices and tells the server, without the real network.
import { mount, Text, View } from "nsh";
import { restore } from "../../api/client";
import { finder, lookForDevices } from "../../api/nearby";
import { ink } from "../../theme";

const device = (key: string, video: boolean) => ({
  kind: video ? "cast" : "airplay",
  key,
  name: key,
  model: "A model",
  address: "192.168.1.9",
  port: 8009,
  video,
});
finder.available = () => true;
finder.players = () => Promise.resolve([device("Den", true), device("Kitchen", false)]);

mount(() => {
  void restore();
  return (
    <View style={{ flex: 1, backgroundColor: ink.page }}>
      <View testID="look" focusable onPress={() => void lookForDevices(true)}>
        <Text>Look</Text>
      </View>
      <View testID="report" focusable onPress={() => void lookForDevices()}>
        <Text>Report</Text>
      </View>
    </View>
  );
});
