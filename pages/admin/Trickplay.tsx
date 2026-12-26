// Administration › Trickplay: the small pictures along the timeline. Where they
// come from, how many are missing, and when Heya makes those.
import { Text, View } from "nsh";
import { plural, t, tx } from "../../i18n";
import { ink, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import * as admin from "../../api/admin";
import { type Live, live, whileWork } from "../../api/live";
import { changes, type Say } from "./changes";
import { WorkNow } from "./WorkNow";
import {
  Badge,
  Choices,
  Explain,
  Freshness,
  Meter,
  outcome,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { count, named } from "./format";

type State = Awaited<ReturnType<typeof admin.previews>>;
type Counted = State["libraries"][number];
// Servers before 0.1.8 name only how many are ready.
type LibraryPreviews =
  & Omit<Counted, "beside" | "made" | "missing">
  & Partial<Pick<Counted, "beside" | "made" | "missing">>;
/** The videos without pictures, also those whose file has a fault. */
const missingOf = (l: LibraryPreviews) =>
  l.missing ?? Math.max(0, l.eligible - l.ready - l.uncounted);
/** The missing ones that Heya can still make. */
const possible = (l: LibraryPreviews) => Math.max(0, missingOf(l) - l.failed);
const facts = (l: LibraryPreviews) =>
  l.beside == null
    ? [
      plural(l.eligible, "{ready} of {n} ready", "{ready} of {n} ready", { ready: count(l.ready) }),
    ]
    : [
      plural(l.beside, "{n} beside your files", "{n} beside your files"),
      plural(l.made ?? 0, "{n} made by Heya", "{n} made by Heya"),
    ];

function Previews(p: { say: Say; state: Live<State> }) {
  const { state } = p;
  const change = changes(p.say, () => state.refresh());
  return (
    <Part id="previews" title={t("Libraries")}>
      <Pending live={state} id="previews" what="Trickplay" />
      <Freshness live={state} id="previews" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 14 }}>
            <Choices
              id="preview-generation"
              label={t("Make missing pictures")}
              items={[
                { id: "on_demand", label: t("When someone plays a title") },
                { id: "all", label: t("Ahead of time") },
              ]}
              value={s().generation}
              choose={(id) =>
                void change.run("generation", async () => {
                  await admin.setPreviews(id === "all" ? "all" : "on_demand");
                  return id === "all"
                    ? t("Heya makes the missing pictures in the background.")
                    : t("Heya makes the missing pictures of a title when someone plays it.");
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              {t(
                "Making them ahead of time reads every video that has none, which can take hours.",
              )}
            </Text>
            <Table
              id="preview-table"
              rows={s().libraries}
              keyOf={(l) => l.library_id}
              empty={t("Add a movie or TV library first.")}
              actionsWidth={190}
              columns={[
                { label: t("Library"), flex: 1.2, text: (l) => l.name },
                { label: t("Kind"), flex: 0.7, text: (l) => named(l.kind) },
                {
                  label: t("Pictures"),
                  flex: 2.6,
                  cell: (l) => (
                    <View style={{ gap: 6, width: "100%" }}>
                      <Text style={[type.time, { fontSize: 13 }]}>
                        {[...facts(l), plural(missingOf(l), "{n} missing", "{n} missing")].join(
                          " · ",
                        )}
                      </Text>
                      <Meter
                        label={t("{name} Trickplay", { name: l.name })}
                        fraction={l.eligible ? l.ready / l.eligible : 0}
                      />
                      {l.dropped || l.failed || l.uncounted
                        ? (
                          <Text style={type.meta}>
                            {[
                              l.dropped
                                ? plural(
                                  l.dropped,
                                  "{n} removed to save space",
                                  "{n} removed to save space",
                                )
                                : "",
                              l.failed
                                ? t(
                                  "{failed} of the missing ones not possible, the file has a fault",
                                  { failed: count(l.failed) },
                                )
                                : "",
                              l.uncounted
                                ? plural(
                                  l.uncounted,
                                  "{n} still being counted",
                                  "{n} still being counted",
                                )
                                : "",
                            ].filter(Boolean).join(" · ")}
                          </Text>
                        )
                        : null}
                    </View>
                  ),
                },
              ]}
              actions={(l) =>
                possible(l)
                  ? (
                    <Button
                      small
                      id={"previews-" + l.library_id}
                      icon="play"
                      label={change.busy() === l.library_id
                        ? t("Starting…")
                        : t("Make the missing ones")}
                      disabled={!!change.busy()}
                      press={() =>
                        void change.run(l.library_id, async () => {
                          const r = await admin.queuePreviews(l.library_id);
                          return r.queued
                            ? plural(
                              r.queued,
                              "Heya makes the pictures for {n} video of {name}.",
                              "Heya makes the pictures for {n} videos of {name}.",
                              { name: l.name },
                            )
                            : t("Heya is already making the missing ones of {name}.", {
                              name: l.name,
                            });
                        })}
                    />
                  )
                  : (
                    <Badge
                      label={!l.eligible ? t("No video") : l.failed
                        // Translators: the previews of all files that can be read are ready.
                        ? tx("every readable file is ready", "All that work")
                        : t("Complete")}
                      tone={l.eligible ? "good" : "quiet"}
                    />
                  )}
            />
          </View>
        )}
      </If>
    </Part>
  );
}

export function TrickplayPanel() {
  const say = outcome();
  const state = live(admin.previews, whileWork(60_000));
  const sum = (of: (l: LibraryPreviews) => number) =>
    (state.data()?.libraries ?? []).reduce((n, l) => n + of(l), 0);
  /** The server tells the two sources apart. */
  const apart = () => state.data()?.libraries.some((l: LibraryPreviews) => l.beside != null);
  const cell = (label: string, of: (l: LibraryPreviews) => number, warn = false) => ({
    label,
    value: state.data() ? count(sum(of)) : "—",
    color: warn && sum(of) ? ink.fair : undefined,
  });
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger
          cells={[
            cell(t("Videos"), (l) => l.eligible),
            ...(apart()
              ? [
                cell(t("Beside your files"), (l) => l.beside ?? 0),
                cell(t("Made by Heya"), (l) => l.made ?? 0),
              ]
              : [cell(t("Ready"), (l) => l.ready)]),
            cell(t("Missing"), missingOf, true),
          ]}
        />
      </View>
      <Panel wide>
        <Explain
          id="trickplay-about"
          text={[
            t("Trickplay is the small pictures you see while you drag along the timeline of a video."),
            t("Heya uses the ones that lie beside your files, in a folder that ends in .trickplay. It makes the ones that are missing itself. Those share the space for converted video."),
          ]}
        />
        {say.view("trickplay-outcome")}
        <WorkNow queue="video_preparation" />
        <Previews say={say} state={state} />
      </Panel>
    </View>
  );
}
