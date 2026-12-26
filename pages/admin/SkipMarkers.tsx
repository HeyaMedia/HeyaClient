// Administration › Skip intro/credits: where the times come from, whether
// Heya asks online, and which libraries look for them ahead of time.
import { Text, View } from "nsh";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { openAdminLibrary } from "../../store";
import * as admin from "../../api/admin";
import type { Schema } from "../../api/client";
import { live } from "../../api/live";
import { changes } from "./changes";
import { WorkNow } from "./WorkNow";
import {
  Badge,
  Explain,
  Freshness,
  Meter,
  outcome,
  Panel,
  Part,
  Pending,
  Switch,
  Table,
} from "./parts";
import { count, named } from "./format";

type Counted = Schema["SkipMarkers"]["libraries"][number];
const known = (c: Counted) => c.chapters + c.detected + c.online;

export function SkipMarkersPanel() {
  const say = outcome();
  const online = live(admin.markers, () => 60_000);
  const libraries = live(admin.libraries, () => 60_000);
  const change = changes(say, () => online.refresh());
  const start = changes(say, () => libraries.refresh());
  const videos = () =>
    (libraries.data() ?? []).filter((l) => ["movies", "tv", "anime"].includes(l.kind));
  // Servers before 0.1.8 do not count them.
  const counted = () => online.data()?.libraries as Counted[] | undefined;
  const of = (id: string) => counted()?.find((c) => c.library_id === id);
  const total = (read: (c: Counted) => number) =>
    counted() ? count(counted()!.reduce((n, c) => n + read(c), 0)) : "—";
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger
          cells={[
            {
              label: "Online lookup",
              value: online.data() ? online.data()!.online_markers ? "On" : "Off" : "—",
            },
            { label: "From chapters", value: total((c) => c.chapters) },
            { label: "Found here", value: total((c) => c.detected) },
            { label: "From services", value: total((c) => c.online) },
            { label: "Without times", value: total((c) => c.videos - known(c)) },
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
                description="Asks TheIntroDB and AniSkip when somebody plays a title, and when a library finds intros. In time they see the titles of your whole library, and this server's address, but no account."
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
                  {
                    label: "Videos with times",
                    flex: 2.2,
                    cell: (l) => {
                      const c = of(l.id);
                      if (!c) return <Text style={type.meta}>{named(l.kind)}</Text>;
                      return (
                        <View style={{ gap: 6 }}>
                          <Text style={[type.label, { fontSize: 13 }]}>
                            {count(known(c)) + " of " + count(c.videos)}
                          </Text>
                          <Meter
                            fraction={c.videos ? known(c) / c.videos : 0}
                            label={l.name + ", videos with times"}
                          />
                          <Text style={[type.meta, { fontSize: 12 }]}>
                            {count(c.chapters) + " chapters · " + count(c.detected) +
                              " found here · " + count(c.online) + " from services"}
                          </Text>
                        </View>
                      );
                    },
                  },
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
