// Administration › Network: how devices and other apps reach this server.
import { openSection } from "../../store";
import { View } from "nsh";
import { t } from "../../i18n";
import { row } from "../../theme";
import { Button } from "../../components/Controls";
import { OwnCertificate } from "./Certificate";
import { CompatibleApps } from "./CompatibleApps";
import { Discovery } from "./Discovery";
import { OwnDomain } from "./Domain";
import { HomeNetwork } from "./HomeNetwork";
import { Explain, Panel } from "./parts";
import { RouterPort } from "./RouterPort";
import { SecureConnections } from "./SecureConnections";

export function NetworkPanel() {
  return (
    <Panel wide>
      <Explain
        id="network-about"
        text={[
          t("Here you choose who can find this server on your home network, and which other apps may use it."),
          t("How fast it answers, who is connected and which sign-ins failed is under Diagnostics, in the tab Traffic."),
        ]}
      />
      <Discovery />
      <CompatibleApps />
      <HomeNetwork />
      <OwnDomain />
      <OwnCertificate />
      <SecureConnections />
      <RouterPort />
      <View style={row}>
        <Button
          small
          quiet
          id="network-traffic"
          label={t("Open Traffic")}
          press={() => openSection("Settings", "Traffic")}
        />
      </View>
    </Panel>
  );
}
