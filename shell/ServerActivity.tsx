import { computed, Scroll, signal, Text, View, type ViewRef, windowSize } from "nsh";
import { Popover } from "nsh/base";
import { capitals, later, listed, plural, said, t } from "../i18n";
import { jobAction } from "../api/admin";
import { shared } from "../api/catalog";
import { signedIn } from "../api/client";
import {
  type AdminActivity,
  adminActivity,
  adminActivityStatus,
  recentAdminActivity,
} from "../api/events";
import { Circle, iconTip, menuRing, Progress, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon } from "../components/Icon";
import { PanelHead, panelSurface } from "../components/Panel";
import { ago, count, named, span } from "../pages/admin/format";
import { openAdminLibrary, openSection } from "../store";
import { center, eases, ink, popupGlass, radius, rounding, row, slab, type } from "../theme";
import { enterPage, focusTarget } from "./focus";

// A running job reads as "FOREIGN TV · PROCESSING". Summaries say "Foreign TV processing".
const verbs = new Map([
  ["library_scan", later("Scanning")],
  ["library_process", later("Processing")],
  ["library_probe", later("Inspecting")],
  ["library_identify", later("Identifying")],
  ["video_keyframes", later("Indexing keyframes")],
  ["video_trickplay", later("Making Trickplay pictures")],
  ["track_loudness", later("Measuring loudness")],
  ["track_fingerprint", later("Fingerprinting audio")],
  ["artwork_warm", later("Preparing artwork")],
  ["sonic_analysis", later("Analyzing")],
  ["detect_markers", later("Finding markers")],
  ["save_beside", later("Saving beside the media")],
  ["metadata_matching", later("Matching metadata")],
]);
// Short, so a queued group fits one pill: "Hibiki loudness ×13".
const nouns = new Map([
  ["library_scan", later("{library} scan")],
  ["library_process", later("{library} processing")],
  ["library_probe", later("{library} inspection")],
  ["library_identify", later("{library} identification")],
  ["video_keyframes", later("{library} keyframes")],
  ["video_trickplay", later("{library} Trickplay")],
  ["track_loudness", later("{library} loudness")],
  ["track_fingerprint", later("{library} fingerprints")],
  ["artwork_warm", later("{library} artwork")],
  ["sonic_analysis", later("{library} music analysis")],
  ["detect_markers", later("{library} skip markers")],
]);
// Workers report a phase. An unknown phase falls back to the job's verb.
const phases: Partial<Record<string, string>> = {
  listing: later("Scanning folders"),
  verifying: later("Checking files"),
  publishing: later("Updating the catalog"),
  inspecting: later("Inspecting media"),
  reading: later("Reading NFO and subtitles"),
  matching: later("Matching metadata"),
  fetching: later("Fetching metadata"),
  analyzing: later("Analyzing audio"),
  detecting: later("Finding intros and credits"),
  waiting: later("Waiting"),
};

const libraryOf = (id?: string | null) =>
  id ? shared().find((library) => library.id === id) : undefined;
const kindName = (entry: AdminActivity) => named(entry.kind) || t("Background job");

function shortName(entry: AdminActivity) {
  const noun = nouns.get(entry.kind);
  const library = libraryOf(entry.library_id)?.name;
  return noun && library ? said(noun, { library }) : kindName(entry);
}

const waiting = (pending: number) =>
  plural(pending, "{value} item waiting", "{value} items waiting", {
    value: pending > 10000 ? "10,000+" : count(pending),
  });

// Running work, plus the metadata backlog, which its consumer works through continuously.
// Rows keep a stable order: by library name, then scans before processing.
const running = computed(() =>
  adminActivity()
    .filter((entry) => entry.state === "running" || entry.kind === "metadata_matching")
    .map((entry) => ({ entry, name: libraryOf(entry.library_id)?.name ?? "￿" + entry.kind }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.entry.kind.localeCompare(b.entry.kind))
    .map(({ entry }) => entry)
);
const queued = computed(() =>
  adminActivity().filter((entry) => entry.state === "queued" && entry.kind !== "metadata_matching")
);
// A failed job that is queued or running again is being retried, so it is not a problem yet.
// Jobs of one kind in one library are one notice, however many failed.
const failures = computed(() => {
  const retried = new Set(adminActivity().map((entry) => `${entry.kind}:${entry.library_id}`));
  return grouped(
    recentAdminActivity().filter((entry) =>
      entry.state === "failed" && !retried.has(`${entry.kind}:${entry.library_id}`)
    ),
  ).slice(0, 3);
});
interface Group {
  key: string;
  entry: AdminActivity;
  count: number;
  ids: string[];
}

// Jobs of one kind in one library read as a single row or pill with a count.
// A row shows the job with the most detail.
function grouped(entries: readonly AdminActivity[]): Group[] {
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.library_id ?? ""}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { key, entry, count: 1, ids: [entry.id] });
    else {
      group.count += 1;
      group.ids.push(entry.id);
      if (!group.entry.current && entry.current) group.entry = entry;
    }
  }
  return [...groups.values()];
}

// Rows with something to show come first. Jobs without progress shrink to one line below them.
const detailed = (entry: AdminActivity) =>
  Boolean(
    entry.current || (entry.done != null && entry.total) || entry.kind === "metadata_matching",
  );
const runningGroups = computed(() =>
  grouped(running()).sort((a, b) => Number(detailed(b.entry)) - Number(detailed(a.entry)))
);
// Up next shows the three largest groups and counts the rest.
const upNext = computed(() => {
  const groups = grouped(queued()).sort((a, b) => b.count - a.count);
  const shown = groups.slice(0, 3);
  const more = groups.slice(3).reduce((sum, group) => sum + group.count, 0);
  return { shown, more };
});
const busy = computed(() => running().length > 0);
const waitingJobs = computed(() => queued().length > 0);
const troubled = computed(() => failures().length > 0);
const lastFinished = () => {
  const done = recentAdminActivity().find((entry) =>
    entry.state === "completed" && entry.finished_at
  );
  return done
    ? t("{done} finished {parse}", {
      done: shortName(done),
      parse: ago(Date.parse(done.finished_at!)),
    })
    : "";
};

function Rule(p: { label: string; color?: string }) {
  return (
    <View style={[row, { gap: 10 }]}>
      <Text style={[type.mono, { color: p.color ?? ink.secondary }]}>{p.label}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
    </View>
  );
}

function JobRow(p: { entry: AdminActivity; count: number }) {
  const library = computed(() => libraryOf(p.entry.library_id));
  const matching = () => p.entry.kind === "metadata_matching";
  const doing = () =>
    (p.entry.phase && said(phases[p.entry.phase])) || said(verbs.get(p.entry.kind)) ||
    kindName(p.entry);
  // "FOREIGN TV · INSPECTING MEDIA", or the work alone when it spans the server.
  const eyebrow = computed(() =>
    capitals(
      [library()?.name, doing(), p.count > 1 ? `×${count(p.count)}` : ""].filter(Boolean).join(
        " · ",
      ),
    )
  );
  const full = computed(() => detailed(p.entry));
  const title = computed(() =>
    p.entry.current ?? (matching() ? waiting(p.entry.pending ?? 0) : doing())
  );
  const detail = computed(() => p.entry.detail ?? "");
  const fraction = computed(() => {
    const { done, total } = p.entry;
    return done != null && total ? done / total : -1;
  });
  const measured = computed(() => fraction() >= 0);
  const amount = computed(() => {
    const { done, total, unit, pending } = p.entry;
    if (done != null && total) return `${count(done)} / ${count(total)} ${unit ?? "files"}`;
    // The metadata backlog moves here once the consumer names what it is matching.
    return matching() && p.entry.current && pending != null ? waiting(pending) : "";
  });
  const pace = computed(() => {
    const { rate_per_minute: rate, remaining_seconds: remaining, unit } = p.entry;
    return [
      rate ? `${count(rate)} ${unit ?? "files"}/min` : "",
      remaining ? t("{remaining} left", { remaining: span(remaining) }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });
  const counted = computed(() => Boolean(amount() || pace()));
  return (
    <View style={{ gap: 3 }}>
      <View style={[row, { gap: 7 }]}>
        <View
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: ink.accent,
            animationName: "pulse",
            animationDuration: 1800,
            animationIterationCount: "infinite",
            animationFrameRate: 30,
          }}
        />
        <Text style={[type.mono, { fontSize: 10.5, flex: 1, minWidth: 0, numberOfLines: 1 }]}>
          {eyebrow()}
        </Text>
      </View>
      {full() ? <Text style={[type.label, { numberOfLines: 1 }]}>{title()}</Text> : null}
      {detail()
        ? <Text style={[type.meta, { color: ink.secondary, numberOfLines: 1 }]}>{detail()}</Text>
        : null}
      {measured()
        ? (
          <View style={{ paddingTop: 5 }}>
            <Progress fraction={fraction()} />
          </View>
        )
        : null}
      {counted()
        ? (
          <View style={[row, { gap: 8, paddingTop: 2 }]}>
            <Text
              style={[type.meta, {
                fontSize: 12,
                fontVariant: ["tabular-nums"],
                flex: 1,
                minWidth: 0,
              }]}
            >
              {amount()}
            </Text>
            {pace()
              ? (
                <Text style={[type.meta, { fontSize: 12, fontVariant: ["tabular-nums"] }]}>
                  {pace()}
                </Text>
              )
              : null}
          </View>
        )
        : null}
    </View>
  );
}

function Pill(p: { text: string }) {
  return (
    <View
      style={{
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: radius.round,
        backgroundColor: ink.surface,
        ...slab(),
      }}
    >
      <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 1 }]}>
        {p.text}
      </Text>
    </View>
  );
}

function CaughtUp() {
  return (
    <View style={[row, { gap: 12 }]}>
      <View
        style={[center, {
          width: 40,
          height: 40,
          borderRadius: radius.round,
          backgroundColor: ink.surface,
          ...slab(),
        }]}
      >
        <Icon name="check" size={18} color={ink.good} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={type.label}>{t("All caught up")}</Text>
        {lastFinished()
          ? <Text style={[type.meta, { numberOfLines: 1 }]}>{lastFinished()}</Text>
          : null}
      </View>
    </View>
  );
}

const pillButton = {
  minHeight: 30,
  paddingHorizontal: 11,
  gap: 6,
  borderRadius: radius.round,
  backgroundColor: ink.surface,
};

/** Damaged songs. Nothing here helps but another file, so it leads to their list. */
function Damaged(p: { entry: AdminActivity; close: () => void }) {
  const library = () => libraryOf(p.entry.library_id)?.name ?? "";
  return (
    <View style={[row, { gap: 10 }]}>
      <Icon name="info" size={16} color={ink.fair} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.label, { fontSize: 13, numberOfLines: 2 }]}>
          {plural(
            p.entry.total ?? 1,
            "{n} song could not be measured",
            "{n} songs could not be measured",
          )}
        </Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{library()}</Text>
      </View>
      <Tap
        depth="raised"
        id="server-activity-damaged"
        label={t("Show the damaged songs")}
        press={() => {
          p.close();
          if (p.entry.library_id) openAdminLibrary(p.entry.library_id, "issues");
        }}
        style={[row, pillButton]}
      >
        <Text style={[type.meta, { fontSize: 12, color: ink.accent }]}>{t("Show")}</Text>
      </Tap>
    </View>
  );
}

function Failure(p: { entry: AdminActivity; ids: readonly string[] }) {
  const state = signal<"idle" | "busy" | "sent" | "failed">("idle");
  // Only River jobs can be retried. Task history entries have UUID ids.
  const jobs = () => p.ids.filter((id) => /^\d+$/.test(id));
  const retryable = () => jobs().length > 0;
  const at = () => p.entry.finished_at ? ago(Date.parse(p.entry.finished_at)) : "";
  const retry = async () => {
    state.set("busy");
    try {
      for (const id of jobs()) await jobAction(Number(id), "retry");
      state.set("sent");
    } catch {
      state.set("failed");
    }
  };
  const action = () =>
    ({ idle: t("Retry"), busy: t("Retrying…"), sent: t("Queued"), failed: t("Try again") })[
      state()
    ];
  return (
    <View style={[row, { gap: 10 }]}>
      <Icon name="info" size={16} color={ink.poor} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.label, { fontSize: 13, numberOfLines: 1 }]}>
          {t("{entry} failed", { entry: shortName(p.entry) }) +
            (p.ids.length > 1 ? ` ×${count(p.ids.length)}` : "")}
        </Text>
        {at() ? <Text style={[type.meta, { fontSize: 12 }]}>{at()}</Text> : null}
      </View>
      {retryable()
        ? (
          <Tap
            depth="raised"
            id={`server-activity-retry-${p.entry.id}`}
            label={t("Retry {entry}", { entry: shortName(p.entry) })}
            press={() => void retry()}
            disabled={state() === "busy" || state() === "sent"}
            style={[row, pillButton]}
          >
            <Icon name="restart" size={13} color={state() === "failed" ? ink.poor : ink.accent} />
            <Text
              style={[type.meta, {
                fontSize: 12,
                color: state() === "failed" ? ink.poor : ink.accent,
              }]}
            >
              {action()}
            </Text>
          </Tap>
        )
        : null}
    </View>
  );
}

function ActivityPanel(p: {
  above: boolean;
  close: () => void;
  closeRef: (node: ViewRef) => void;
  viewJobs: () => void;
}) {
  onEscape(p.close);
  const status = adminActivityStatus;
  const hasEntries = computed(() => adminActivity().length > 0 || failures().length > 0);
  const summary = computed(() =>
    busy() ? plural(running().length, "{n} running", "{n} running") : ""
  );
  return (
    <View testID="server-activity-panel">
      <PanelHead title={t("Activity")} line={summary()} lineColor={ink.accent}>
        <Circle
          label={t("Close server activity")}
          icon="close"
          size={17}
          node={p.closeRef}
          press={p.close}
        />
      </PanelHead>
      {/* Grow with the window. The list scrolls only when the window is too short. */}
      <Scroll
        style={{ maxHeight: Math.max(75, windowSize().height - (p.above ? 190 : 215)) }}
        contentStyle={{ gap: 18, paddingHorizontal: 18, paddingVertical: 16 }}
      >
        {status() === "live" ? null : (
          <Text
            accessibilityLiveRegion="polite"
            style={[type.meta, { color: status() === "disconnected" ? ink.fair : ink.secondary }]}
          >
            {status() === "disconnected"
              ? hasEntries() ? t("Reconnecting. Activity may be out of date.") : t("Reconnecting…")
              : t("Loading activity…")}
          </Text>
        )}
        {status() === "live" || hasEntries()
          ? (
            <>
              {busy()
                ? (
                  <View style={{ gap: 14 }}>
                    <Each of={runningGroups()} key={(group) => group.key}>
                      {(group) => <JobRow entry={group().entry} count={group().count} />}
                    </Each>
                  </View>
                )
                : <CaughtUp />}
              {waitingJobs()
                ? (
                  <View style={{ gap: 10 }}>
                    <Rule
                      label={capitals(t("Up next · {queued}", { queued: count(queued().length) }))}
                    />
                    <View style={[row, { flexWrap: "wrap", gap: 6 }]}>
                      <Each of={upNext().shown} key={(group) => group.key}>
                        {(group) => (
                          <Pill
                            text={shortName(group().entry) +
                              (group().count > 1 ? ` ×${count(group().count)}` : "")}
                          />
                        )}
                      </Each>
                      {upNext().more
                        ? <Pill text={plural(upNext().more, "{n} more", "{n} more")} />
                        : null}
                    </View>
                  </View>
                )
                : null}
              {troubled()
                ? (
                  <View style={{ gap: 10 }}>
                    <Rule label={capitals(t("Needs attention"))} color={ink.poor} />
                    <Each of={failures()} key={(group) => group.key}>
                      {(group) =>
                        group().entry.kind === "unmeasured_songs"
                          ? <Damaged entry={group().entry} close={p.close} />
                          : <Failure entry={group().entry} ids={group().ids} />}
                    </Each>
                  </View>
                )
                : null}
            </>
          )
          : null}
      </Scroll>
      <View style={{ borderTopWidth: 1, borderColor: ink.rule, padding: 5 }}>
        <Tap
          id="server-activity-jobs"
          label={t("View jobs")}
          press={p.viewJobs}
          style={[row, {
            minHeight: 44,
            justifyContent: "space-between",
            paddingHorizontal: 11,
            ...rounding.button,
          }]}
        >
          <Text style={[type.label, { color: ink.accent }]}>{t("View all jobs")}</Text>
          <Icon name="right" size={14} color={ink.accent} />
        </Tap>
      </View>
    </View>
  );
}

function ActivityControl(p: { above: boolean }) {
  const open = signal(false);
  // Like Plex, the trigger shows how many things are running next to the icon.
  const active = computed(() => adminActivityStatus() === "live" ? running().length : 0);
  const failed = computed(() => adminActivityStatus() === "live" && failures().length > 0);
  const label = () =>
    listed(
      t("Server activity"),
      active() ? plural(active(), "{n} running", "{n} running") : "",
      failed() ? t("needs attention") : "",
    );
  const tip = iconTip(() => t("Server activity"));
  const target = focusTarget();
  const focus = menuRing();
  let closeButton: ViewRef | undefined;
  let showJobs = false;
  const close = () => open.set(false);
  return (
    <Popover
      testID="server-activity"
      ref={target.ref}
      accessibilityLabel={label()}
      tooltip={open() ? undefined : tip.tooltip()}
      onFocusIn={() => {
        target.onFocus();
        tip.focus();
        focus.focus();
      }}
      onFocusOut={() => {
        target.onBlur();
        tip.blur();
        focus.blur();
      }}
      hoverStyle={{ backgroundColor: ink.hover }}
      style={[eases(), { flexShrink: 0, borderRadius: radius.round }]}
      open={open()}
      onOpenChange={(event) => open.set(event.open)}
      onOpen={() => closeButton?.focus()}
      onClose={() => {
        if (!showJobs) return;
        showJobs = false;
        if (adminActivityStatus() !== "idle") enterPage(() => openSection("Settings", "Activity"));
      }}
      placement={p.above ? "top" : "bottom"}
      align="end"
      offset={8}
      margin={12}
      popupMacos={popupGlass()}
      popupStyle={panelSurface(400)}
      trigger={
        <View
          style={[row, center, {
            minWidth: 44,
            height: 44,
            gap: 6,
            paddingHorizontal: active() ? 11 : 0,
            borderRadius: radius.round,
            backgroundColor: open() ? ink.selected : ink.clear,
          }, focus.style()]}
        >
          {active()
            ? <Text style={[type.label, { color: ink.accent }]}>{count(active())}</Text>
            : null}
          {/* The icon breathes while work runs. Reduced motion keeps it still. */}
          <View
            style={active()
              ? {
                animationName: "pulse",
                animationDuration: 2200,
                animationIterationCount: "infinite",
                animationFrameRate: 30,
              }
              : undefined}
          >
            <Icon name="activity" size={21} color={active() || open() ? ink.accent : ink.text} />
          </View>
          {failed()
            ? (
              <View
                testID="server-activity-failed"
                style={[center, {
                  position: "absolute",
                  top: 5,
                  right: 5,
                  width: 15,
                  height: 15,
                  borderRadius: radius.round,
                  backgroundColor: ink.poor,
                }]}
              >
                <Text style={{ fontSize: 11, lineHeight: 15, fontWeight: 800, color: ink.raised }}>
                  !
                </Text>
              </View>
            )
            : null}
        </View>
      }
    >
      <ActivityPanel
        above={p.above}
        close={close}
        closeRef={(node) => {
          closeButton = node;
        }}
        viewJobs={() => {
          showJobs = true;
          close();
        }}
      />
    </Popover>
  );
}

export function ServerActivity(p: { above?: boolean }) {
  // The transport leaves activity idle until it receives an admin-authorized snapshot.
  return (
    <>
      {signedIn() && adminActivityStatus() !== "idle"
        ? <ActivityControl above={!!p.above} />
        : null}
    </>
  );
}
