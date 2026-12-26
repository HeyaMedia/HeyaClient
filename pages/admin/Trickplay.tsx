// Administration › Trickplay: the small pictures along the timeline. Where they
// come from, how many are missing, and when Heya makes those.
import { Text, View } from "nsh";
import { ink, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import * as admin from "../../api/admin";
import { type Live, live } from "../../api/live";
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
import { count, named, plural } from "./format";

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
    ? [count(l.ready) + " of " + count(l.eligible) + " ready"]
    : [count(l.beside) + " beside your files", count(l.made ?? 0) + " made by Heya"];

function Previews(p: { say: Say; state: Live<State> }) {
  const { state } = p;
  const change = changes(p.say, () => state.refresh());
  return (
    <Part id="previews" title="Libraries">
      <Pending live={state} id="previews" what="Trickplay" />
      <Freshness live={state} id="previews" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 14 }}>
            <Choices
              id="preview-generation"
              label="Make missing pictures"
              items={[
                { id: "on_demand", label: "When someone plays a title" },
                { id: "all", label: "Ahead of time" },
              ]}
              value={s().generation}
              choose={(id) =>
                void change.run("generation", async () => {
                  await admin.setPreviews(id === "all" ? "all" : "on_demand");
                  return id === "all"
                    ? "Heya makes the missing pictures in the background."
                    : "Heya makes the missing pictures of a title when someone plays it.";
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              Making them ahead of time reads every video that has none, which can take hours.
            </Text>
            <Table
              id="preview-table"
              rows={s().libraries}
              keyOf={(l) => l.library_id}
              empty="No movie or TV library is registered."
              actionsWidth={190}
              columns={[
                { label: "Library", flex: 1.2, text: (l) => l.name },
                { label: "Kind", flex: 0.7, text: (l) => named(l.kind) },
                {
                  label: "Pictures",
                  flex: 2.6,
                  cell: (l) => (
                    <View style={{ gap: 6, width: "100%" }}>
                      <Text style={[type.time, { fontSize: 13 }]}>
                        {[...facts(l), count(missingOf(l)) + " missing"].join(" · ")}
                      </Text>
                      <Meter
                        label={l.name + " Trickplay"}
                        fraction={l.eligible ? l.ready / l.eligible : 0}
                      />
                      {l.dropped || l.failed || l.uncounted
                        ? (
                          <Text style={type.meta}>
                            {[
                              l.dropped ? count(l.dropped) + " removed to save space" : "",
                              l.failed
                                ? count(l.failed) +
                                  " of the missing ones not possible, the file has a fault"
                                : "",
                              l.uncounted ? count(l.uncounted) + " still being counted" : "",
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
                      label={change.busy() === l.library_id ? "Queuing…" : "Make the missing ones"}
                      disabled={!!change.busy()}
                      press={() =>
                        void change.run(l.library_id, async () => {
                          const r = await admin.queuePreviews(l.library_id);
                          return r.queued
                            ? "Queued " + plural(r.queued, "video") + " of " + l.name + "."
                            : "The missing ones of " + l.name + " are queued already.";
                        })}
                    />
                  )
                  : (
                    <Badge
                      label={!l.eligible ? "No video" : l.failed ? "All that work" : "Complete"}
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
  const state = live(admin.previews, () => 60_000);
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
            cell("Videos", (l) => l.eligible),
            ...(apart()
              ? [
                cell("Beside your files", (l) => l.beside ?? 0),
                cell("Made by Heya", (l) => l.made ?? 0),
              ]
              : [cell("Ready", (l) => l.ready)]),
            cell("Missing", missingOf, true),
          ]}
        />
      </View>
      <Panel wide>
        <Explain
          id="trickplay-about"
          text={[
            "Trickplay is the small pictures you see while you drag along the timeline of a video.",
            "Heya uses the ones that lie beside your files, in a folder that ends in .trickplay. It makes the ones that are missing itself. Those share the space for converted video.",
          ]}
        />
        {say.view("trickplay-outcome")}
        <WorkNow queue="video_preparation" />
        <Previews say={say} state={state} />
      </Panel>
    </View>
  );
}
