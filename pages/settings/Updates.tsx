// Settings > This device: the version of the app, and newer ones.
import { appInfo, openUrl, platform, Text, View } from "nsh";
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
  const version = update()?.version;
  switch (updateStep()) {
    case "checking":
      return "Looking for a new version…";
    case "current":
      return "This is the newest version.";
    case "found":
      return update()!.canInstall
        ? `Version ${version} is available.`
        : `Version ${version} is available. Install it the way you installed Heya.`;
    case "loading":
      return `Loading version ${version}: ${Math.round(updateLoaded() * 100)}%`;
    case "ready":
      return `Version ${version} is ready. It opens with the next start of Heya.`;
    case "failed":
      return updateProblem();
    default:
      return "New versions come from Heya's releases on GitHub.";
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
            label="Restart now"
            press={() => void restartToUpdate()}
          />
        )
        : loads()
        ? <Button small primary id="update-load" label="Load it" press={() => void loadUpdate()} />
        : elsewhere()
        ? (
          <Button
            small
            primary
            id="update-page"
            label="Open the download page"
            press={() => void openUrl(releasePage(update()!.version))}
          />
        )
        : (
          <Button
            small
            id="update-check"
            label="Check for updates"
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
      <Text style={[type.title, { fontSize: 15 }]}>{"New in " + update()!.version}</Text>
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
      <Row name="Version">
        <Value text={(info.name ?? "Heya") + " " + (info.version ?? "")} />
      </Row>
      {updates()
        ? (
          <>
            <Row id="update" name="New versions" description={state()}>
              <Action />
            </Row>
            {update() && changes(update()!.notes).length ? <News /> : null}
            <Setting
              id="auto-updates"
              name="Update automatically"
              description="Looks for a new version every few hours. Where Heya can replace itself, it also loads the version, which opens with the next start."
              state={autoUpdates}
            />
          </>
        )
        : platform.os === "web"
        ? null
        : (
          <Row
            id="update"
            name="New versions"
            description="This is a development run. Only the installed app gets new versions."
          />
        )}
    </>
  );
}
