// Administration › Network: how devices and other apps reach this server.
import { openSection } from "../../store";
import { View } from "nsh";
import { row } from "../../theme";
import { Button } from "../../components/Controls";
import { CompatibleApps } from "./CompatibleApps";
import { Discovery } from "./Discovery";
import { Explain, Panel } from "./parts";

export function NetworkPanel() {
  return (
    <Panel wide>
      <Explain
        id="network-about"
        text={[
          "Here you choose who can find this server on your home network, and which other apps may use it.",
          "How fast it answers, who is connected and which sign-ins failed is under Diagnostics, in the tab Traffic.",
        ]}
      />
      <Discovery />
      <CompatibleApps />
      <View style={row}>
        <Button
          small
          quiet
          id="network-traffic"
          label="Open Traffic"
          press={() => openSection("Settings", "Traffic")}
        />
      </View>
    </Panel>
  );
}
