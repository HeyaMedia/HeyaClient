// Administration › Skip intro/credits: where the times come from, whether
// Heya asks online, and which libraries look for them ahead of time.
import { Text, View } from "nsh";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { openAdminLibrary } from "../../store";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { changes } from "./changes";
import { WorkNow } from "./WorkNow";
import { Badge, Explain, Freshness, outcome, Panel, Part, Pending, Switch, Table } from "./parts";
import { count, named } from "./format";

export function SkipMarkersPanel() {
  const say = outcome();
  const online = live(admin.markers, () => 60_000);
  const libraries = live(admin.libraries, () => 60_000);
  const change = changes(say, () => online.refresh());
  const start = changes(say, () => libraries.refresh());
  const videos = () =>
    (libraries.data() ?? []).filter((l) => ["movies", "tv", "anime"].includes(l.kind));
  const series = () => videos().filter((l) => l.kind !== "movies");
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger
          cells={[
            {
              label: "Online lookup",
              value: online.data() ? online.data()!.online_markers ? "On" : "Off" : "—",
            },
            {
              label: "Libraries that compare episodes",
              value: libraries.data()
                ? count(series().filter((l) => l.detect_markers).length) + " of " +
                  count(series().length)
                : "—",
            },
          ]}
        />
      </View>
      <Panel wide>
        <Explain
          id="skip-about"
          text={[
            "These times are behind the buttons Skip intro, Skip recap and Skip credits in the player.",
            "Heya takes the chapters in your files first. Then it asks online, if that is on. For what is still missing it compares the sound of the episodes of a season, and in a movie it looks for the dark end credits.",
            "Each account chooses under Playback whether the player skips by itself.",
          ]}
        />
        {say.view("skip-outcome")}
        <Part id="skip-markers" title="Online">
          <Pending live={online} id="skip-markers" what="online lookup" />
          <Freshness live={online} id="skip-markers" />
          <If when={online.data()}>
            {(s) => (
              <Switch
                id="online-markers"
                name="Look up intros and credits online"
                description="Asks TheIntroDB and AniSkip when somebody plays a title, and when a library finds intros. They see the titles and this server's address, but no account."
                on={s().online_markers}
                change={(on) =>
                  void change.run("markers", async () => {
                    await admin.setMarkers(on);
                    return on
                      ? "Heya looks up the times online first."
                      : "Heya asks no other service. Times it already found stay in use.";
                  })}
              />
            )}
          </If>
        </Part>
        <WorkNow queue="markers" />
        <Part id="skip-libraries" title="Libraries">
          <Pending live={libraries} id="skip-libraries" what="your libraries" />
          <Freshness live={libraries} id="skip-libraries" />
          <If when={libraries.data()}>
            {() => (
              <Table
                id="skip-table"
                rows={videos()}
                keyOf={(l) => l.id}
                empty="No movie or TV library is registered."
                actionsWidth={250}
                columns={[
                  { label: "Library", flex: 1.4, text: (l) => l.name },
                  { label: "Kind", flex: 0.8, text: (l) => named(l.kind) },
                  {
                    label: "Compares episodes",
                    flex: 1.2,
                    cell: (l) =>
                      l.kind === "movies" ? <Text style={type.meta}>Not for movies</Text> : (
                        <Badge
                          label={l.detect_markers ? "On" : "Off"}
                          tone={l.detect_markers ? "good" : "quiet"}
                        />
                      ),
                  },
                ]}
                actions={(l) => (
                  <View style={[row, { gap: 8 }]}>
                    <Button
                      small
                      quiet
                      id={"skip-settings-" + l.id}
                      label="Settings"
                      press={() => openAdminLibrary(l.id, "settings")}
                    />
                    <Button
                      small
                      id={"skip-find-" + l.id}
                      icon="play"
                      label={l.kind === "movies" ? "Find credits now" : "Find intros now"}
                      disabled={!!start.busy()}
                      press={() =>
                        void start.run(l.id, async () => {
                          await admin.detectMarkers(l.id);
                          return l.name + " is queued. Follow it in Activity.";
                        })}
                    />
                  </View>
                )}
              />
            )}
          </If>
        </Part>
      </Panel>
    </View>
  );
}
