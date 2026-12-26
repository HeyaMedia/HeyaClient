// Settings > This device: what Discord may show.
import { Discord } from "heya-native";
import { openUrl, signal, Text, View } from "nsh";
import { t } from "../../i18n";
import { maySharePlaying } from "../../api/rights";
import { Button } from "../../components/Controls";
import {
  builtInApp,
  discord,
  type DiscordKind,
  discordOn,
  isAppId,
  setDiscord,
  turnDiscord,
} from "../../player/Discord";
import { row, type } from "../../theme";
import { Field } from "../admin/parts";
import { divided, Group, Row, SwitchChoice } from "./controls";

const kinds = (): [DiscordKind, string][] => [
  ["music", t("Music")],
  ["video", t("Movies and episodes")],
  ["spoken", t("Podcasts and audiobooks")],
  ["radio", t("Radio")],
];

function Application() {
  const draft = signal(discord().app);
  const wrong = () => !!draft() && !isAppId(draft().trim());
  return (
    <View style={[divided, { paddingHorizontal: 18, paddingVertical: 16, gap: 12 }]}>
      <Field
        id="discord-app"
        label={t("Application ID")}
        autoComplete="off"
        value={draft()}
        hint={t(
          "Discord shows what you play under the name of an application. Create one named Heya on Discord's developer page and copy its Application ID.",
        )}
        error={wrong() ? t("An application ID has 17 to 20 digits.") : undefined}
        change={(text) => {
          draft.set(text);
          const app = text.trim();
          if (!app || isAppId(app)) setDiscord({ app });
        }}
      />
      <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
        <Button
          small
          label={t("Open Discord's developer page")}
          press={() => void openUrl("https://discord.com/developers/applications")}
        />
        {discord().app ? null : <Text style={type.meta}>{t("Nothing shows without it.")}</Text>}
      </View>
    </View>
  );
}

export function DiscordGroup() {
  if (!Discord.available()) return null;
  return (
    <Group title="Discord">
      {maySharePlaying()
        ? (
          <SwitchChoice
            id="discord"
            name={t("Show in Discord")}
            description={t(
              "People on Discord see what you play, while the Discord app runs on this computer. They see titles and times, not your server.",
            )}
            checked={discordOn()}
            change={turnDiscord}
          />
        )
        : (
          <Row
            id="discord-refused"
            name={t("Show in Discord")}
            description={t("An administrator has to allow this for your account.")}
          />
        )}
      {discordOn()
        ? (
          <>
            {builtInApp ? null : <Application />}
            <SwitchChoice
              id="discord-private"
              name={t("Private mode")}
              description={t(
                "Shows nothing until you turn it off again. The command palette has it too.",
              )}
              checked={discord().hidden}
              change={(hidden) => setDiscord({ hidden })}
            />
            <Each of={kinds()}>
              {(kind) => (
                <SwitchChoice
                  id={"discord-" + kind()[0]}
                  name={kind()[1]}
                  description=""
                  checked={!discord().off.includes(kind()[0])}
                  change={(on) =>
                    setDiscord({
                      off: on
                        ? discord().off.filter((k) => k !== kind()[0])
                        : [...discord().off, kind()[0]],
                    })}
                />
              )}
            </Each>
          </>
        )
        : null}
    </Group>
  );
}
