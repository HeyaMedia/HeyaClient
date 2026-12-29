// Administration › Skip intro/credits: where the times come from, whether
// Heya asks online, and which libraries look for them ahead of time.
import { Text, View } from "nsh";
import { plural, t } from "../../i18n";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { SettingsTiles } from "./parts";
import { openAdminLibrary } from "../../store";
import * as admin from "../../api/admin";
import type { Schema } from "../../api/client";
import { live, onNews, whileWork } from "../../api/live";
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
export const known = (c: Counted) => c.chapters + c.detected + c.online;

export function SkipMarkersPanel() {
  const say = outcome();
  const online = live(admin.markers, whileWork(60_000));
  const libraries = live(admin.libraries, onNews);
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
        <SettingsTiles
          cells={[
            {
              label: t("Look online"),
              value: online.data() ? online.data()!.online_markers ? t("On") : t("Off") : "—",
            },
            { label: t("From chapters"), value: total((c) => c.chapters) },
            { label: t("Found here"), value: total((c) => c.detected) },
            { label: t("From services"), value: total((c) => c.online) },
            { label: t("Without times"), value: total((c) => c.videos - known(c)) },
          ]}
        />
      </View>
      <Panel wide>
        <Explain
          id="skip-about"
          text={[
            t("These times are behind the buttons Skip intro, Skip recap and Skip credits in the player."),
            t("Heya takes the chapters in your files first. Then it asks online, if that is on. For what is still missing it compares the sound of the episodes of a season, and in a movie it looks for the dark end credits."),
            t("Each account chooses under Playback whether the player skips by itself."),
          ]}
        />
        {say.view("skip-outcome")}
        <Part id="skip-markers" title={t("Online")}>
          <Pending live={online} id="skip-markers" what={t("looking online")} />
          <Freshness live={online} id="skip-markers" />
          <If when={online.data()}>
            {(s) => (
              <Switch
                id="online-markers"
                name={t("Look up intros and credits online")}
                description={t(
                  "Asks TheIntroDB and AniSkip when somebody plays a title, and when a library finds intros. In time they see the titles of your whole library, and this server's address, but no account.",
                )}
                on={s().online_markers}
                change={(on) =>
                  void change.run("markers", async () => {
                    await admin.setMarkers(on);
                    return on
                      ? t("Heya looks up the times online first.")
                      : t("Heya asks no other service. Times it already found stay in use.");
                  })}
              />
            )}
          </If>
        </Part>
        <WorkNow queue="markers" />
        <Part id="skip-libraries" title={t("Libraries")}>
          <Pending live={libraries} id="skip-libraries" what={t("your libraries")} />
          <Freshness live={libraries} id="skip-libraries" />
          <If when={libraries.data()}>
            {() => (
              <Table
                id="skip-table"
                rows={videos()}
                keyOf={(l) => l.id}
                empty={t("Add a movie or TV library first.")}
                actionsWidth={250}
                columns={[
                  {
                    label: t("Library"),
                    flex: 1.4,
                    cell: (l) => (
                      <View>
                        <Text style={type.label}>{l.name}</Text>
                        <Text style={type.meta}>{named(l.kind)}</Text>
                      </View>
                    ),
                  },
                  {
                    label: t("Videos with times"),
                    flex: 2.2,
                    cell: (l) => (
                      <View style={{ gap: 6 }}>
                        {!of(l.id) ? <Text style={type.meta}>{t("Unknown")}</Text> : null}
                        <If when={of(l.id)}>
                          {(c) => (
                            <>
                              <Text style={[type.label, { fontSize: 13 }]}>
                                {t("{known} of {videos}", {
                                  known: count(known(c())),
                                  videos: count(c().videos),
                                })}
                              </Text>
                              <Meter
                                fraction={c().videos ? known(c()) / c().videos : 0}
                                label={t("{name}, videos with times", { name: l.name })}
                              />
                              <Text style={[type.meta, { fontSize: 12 }]}>
                                {plural(
                                  c().chapters,
                                  "{n} chapters · {detected} found here · {online} from services",
                                  "{n} chapters · {detected} found here · {online} from services",
                                  { detected: count(c().detected), online: count(c().online) },
                                )}
                              </Text>
                            </>
                          )}
                        </If>
                      </View>
                    ),
                  },
                  {
                    label: t("Compares episodes"),
                    flex: 1.2,
                    cell: (l) =>
                      l.kind === "movies"
                        ? <Text style={type.meta}>{t("Not for movies")}</Text>
                        : (
                          <Badge
                            label={l.detect_markers ? t("On") : t("Off")}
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
                      label={t("Settings")}
                      press={() => openAdminLibrary(l.id, "settings")}
                    />
                    <Button
                      small
                      id={"skip-find-" + l.id}
                      icon="play"
                      label={l.kind === "movies" ? t("Find credits now") : t("Find intros now")}
                      disabled={!!start.busy()}
                      press={() =>
                        void start.run(l.id, async () => {
                          await admin.detectMarkers(l.id);
                          return t("{name} starts soon. See how far it is in Activity.", {
                            name: l.name,
                          });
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
