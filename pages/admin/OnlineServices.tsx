import { t } from "../../i18n";
import { openSection } from "../../store";
import { Button } from "../../components/Controls";
import { Group, Row } from "../settings/controls";
import { AiPanel } from "./Ai";
import { ListeningServices } from "./Scrobbling";
import { SongRecognition } from "./SongRecognition";
import { SubtitleAccount } from "./SubtitleAccount";
import { Translation } from "./Translation";
import { Panel, Part } from "./parts";

export function OnlineServices(p: { area: string }) {
  if (p.area === "AI key") return <AiPanel account />;
  return (
    <Panel gap={18}>
      {p.area === "Online services"
        ? (
          <>
            <Group>
              <Row
                name="heya.media"
                description={t("Titles, pictures and descriptions. No account needed.")}
              >
                <Button
                  small
                  label={t("Matches")}
                  press={() => openSection("Settings", "Metadata")}
                />
              </Row>
            </Group>
            <SubtitleAccount />
          </>
        )
        : (
          <>
            <SongRecognition />
            <ListeningServices />
            <Part title={t("Lyrics translation")}>
              <Translation />
            </Part>
          </>
        )}
    </Panel>
  );
}
