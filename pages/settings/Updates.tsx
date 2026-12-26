// Settings > This device: the version of the app, and newer ones.
import { appInfo, openUrl, platform, Text, View } from "nsh";
import { t } from "../../i18n";
import { Button } from "../../components/Controls";
import { autoUpdates } from "../../preferences";
import {
  changes,
  loadUpdate,
  lookForUpdate,
  releasePage,
  restartToUpdate,
  update,
  updateLoaded,
  updateProblem,
  updates,
  updateStep,
} from "../../shell/updates";
import { ink, row, type } from "../../theme";
import { divided, Row, Setting, Value } from "./controls";

function state() {
  const version = update()?.version ?? "";
  switch (updateStep()) {
    case "checking":
      return t("Looking for a new version…");
    case "current":
      return t("This is the newest version.");
    case "found":
      return update()!.canInstall
        ? t("Version {version} is available.", { version })
        : t("Version {version} is available. Install it the way you installed Heya.", { version });
    case "loading":
      return t("Loading version {version}: {loaded}%", {
        version,
        loaded: Math.round(updateLoaded() * 100),
      });
    case "ready":
      return t("Version {version} is ready. It opens with the next start of Heya.", { version });
    case "failed":
      return updateProblem();
    default:
      return t("New versions come from Heya's releases on GitHub.");
  }
}

function Action() {
  const step = updateStep;
  const loads = () => step() === "found" && update()!.canInstall;
  const elsewhere = () => step() === "found" && !update()!.canInstall;
  return (
    <>
      {step() === "ready"
        ? (
          <Button
            small
            primary
            id="update-restart"
            icon="restart"
            label={t("Restart now")}
            press={() => void restartToUpdate()}
          />
        )
        : loads()
        ? (
          <Button
            small
            primary
            id="update-load"
            label={t("Load it")}
            press={() => void loadUpdate()}
          />
        )
        : elsewhere()
        ? (
          <Button
            small
            primary
            id="update-page"
            label={t("Open the download page")}
            press={() => void openUrl(releasePage(update()!.version))}
          />
        )
        : (
          <Button
            small
            id="update-check"
            label={t("Check for updates")}
            disabled={step() === "checking" || step() === "loading"}
            press={() => void lookForUpdate()}
          />
        )}
    </>
  );
}

function News() {
  return (
    <View style={[divided, { paddingHorizontal: 18, paddingVertical: 14, gap: 8 }]}>
      <Text style={[type.title, { fontSize: 15 }]}>
        {t("New in {version}", { version: update()!.version })}
      </Text>
      <Each of={changes(update()!.notes)} key={(line) => line.text}>
        {(line) =>
          line().heading
            ? <Text style={[type.label, { marginTop: 6 }]}>{line().text}</Text>
            : (
              <View style={[row, { gap: 9, alignItems: "flex-start" }]}>
                <Text style={[type.meta, { lineHeight: 20, color: ink.muted }]}>•</Text>
                <Text style={[type.meta, { flex: 1, fontSize: 13, lineHeight: 20 }]}>
                  {line().text}
                </Text>
              </View>
            )}
      </Each>
    </View>
  );
}

export function VersionRows() {
  const info = appInfo();
  return (
    <>
      <Row name={t("Version")}>
        <Value text={(info.name ?? "Heya") + " " + (info.version ?? "")} />
      </Row>
      {updates()
        ? (
          <>
            <Row id="update" name={t("Updates")} description={state()}>
              <Action />
            </Row>
            {update() && changes(update()!.notes).length ? <News /> : null}
            <Setting
              id="auto-updates"
              name={t("Update automatically")}
              description={t(
                "Looks for a new version every few hours. Where Heya can replace itself, it also loads the version, which opens with the next start.",
              )}
              state={autoUpdates}
            />
          </>
        )
        : platform.os === "web"
        ? null
        : (
          <Row
            id="update"
            name={t("Updates")}
            description={t("This is a development run. Only the installed app gets new versions.")}
          />
        )}
    </>
  );
}
