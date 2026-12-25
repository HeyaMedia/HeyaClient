// A library's scan: its state, the running job and the options to start one.
import { computed, signal, Text, untracked, View } from "nsh";
import * as admin from "../../api/admin";
import type { AdminLibrary } from "../../api/admin";
import { describe } from "../../api/client";
import { type Live, live } from "../../api/live";
import { Button } from "../../components/Controls";
import { ink, radius, row, type } from "../../theme";
import { jobFinal, jobState, plural, problem, scanState, stage, type Tone } from "./format";
import { Badge, confirmation, Freshness, Meter, Notice, Part, Pending, Switch } from "./parts";

export function libraryState(library: AdminLibrary): [string, Tone] {
  const scan = library.last_scan;
  if (!scan) return ["Not scanned yet", "quiet"];
  if (scan.outcome === "failed" && scan.summary === "root_offline") {
    return ["Folder offline", "poor"];
  }
  if (scan.waiting) return ["Scan waits to go on", "quiet"];
  return stage(scanState(scan));
}

/** Starts a scan of every library, and says how many. */
export async function scanAll() {
  const { job_ids } = await admin.scanAll();
  return job_ids.length
    ? "Queued " + plural(job_ids.length, "library scan") + "."
    : "Every library is already waiting for a scan or being scanned.";
}
/** Stops every scan. One that runs ends at its next file. */
export async function stopScans() {
  const { cancelled, stopping } = await admin.cancelScans();
  if (stopping) {
    return "Stopped " + plural(cancelled + stopping, "scan") + ". " +
      (stopping === 1 ? "The running one ends" : "The running ones end") + " at the next file.";
  }
  return cancelled ? "Stopped " + plural(cancelled, "scan") + "." : "No scan was running.";
}

export function ScanTracker(
  p: { library: () => AdminLibrary; job: number; changed: () => void; dismiss: () => void },
) {
  const confirm = confirmation();
  const status: Live<{ job: Awaited<ReturnType<typeof admin.job>> }> = live(
    async () => ({ job: await admin.job(p.job) }),
    () => {
      const current = untracked(status.data);
      return current && (!current.job || jobFinal(current.job.state)) ? 0 : 1000;
    },
  );
  let notified = false;
  const view = computed(() => {
    const current = status.data();
    if (!current) return undefined;
    const job = current.job;
    const done = !job || jobFinal(job.state);
    if (done && !notified) {
      notified = true;
      queueMicrotask(p.changed);
    }
    return { job, done, state: job ? jobState(job.state) : stage("expired") };
  });
  return (
    <View
      testID={"tracker-" + p.job}
      style={{ gap: 8, padding: 12, borderRadius: radius.button, backgroundColor: ink.raised }}
    >
      <Pending live={status} id={"tracker-" + p.job} what="the scan job" />
      <If when={view()}>
        {(current) => (
          <>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Text style={type.mono}>{"SCAN JOB " + p.job}</Text>
              <Badge
                id={"tracker-stage-" + p.job}
                label={current().state[0]}
                tone={current().state[1]}
              />
            </View>
            {current().job?.state === "running"
              ? <Meter label={p.library().name + " scan in progress"} fraction={undefined} />
              : null}
            {current().job?.error_code
              ? <Notice tone="poor" text={problem(current().job!.error_code)} />
              : null}
            <View style={[row, { gap: 8 }]}>
              {current().done
                ? (
                  <Button
                    small
                    quiet
                    id={"dismiss-scan-" + p.job}
                    label="Dismiss"
                    press={p.dismiss}
                  />
                )
                : (
                  <Button
                    small
                    id={"cancel-scan-" + p.job}
                    label="Cancel scan"
                    press={() =>
                      confirm.ask({
                        title: "Cancel scan?",
                        text: "Stop the scan of " + p.library().name + "?",
                        action: "Cancel scan",
                        run: async () => {
                          await admin.jobAction(p.job, "cancel");
                          await status.refresh();
                        },
                      })}
                  />
                )}
            </View>
          </>
        )}
      </If>
      <Freshness live={status} id={"tracker-" + p.job} />
      {confirm.view()}
    </View>
  );
}

export function StartScan(p: { library: () => AdminLibrary; started: (job: number) => void }) {
  const reprobe = signal(false);
  const verify = signal(false);
  const busy = signal(false);
  const error = signal("");
  async function go() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const { job_id } = await admin.startScan(untracked(p.library).id, {
        reprobe: untracked(reprobe),
        verify: untracked(verify),
      });
      p.started(job_id);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Part id="library-scan-options" title="Scan options">
      <Text style={type.body}>
        The scan finds new, changed and missing files across this library's folders.
      </Text>
      <Switch
        id="scan-reprobe"
        name="Inspect every file again"
        description="Read the container, streams and chapters of unchanged files too."
        on={reprobe()}
        change={(v) => reprobe.set(v)}
      />
      <Switch
        id="scan-verify"
        name="Check that media decodes"
        description="Decode a short sample of each audio and video file to find damaged files."
        on={verify()}
        change={(v) => verify.set(v)}
      />
      {error() ? <Notice id="scan-error" tone="poor" text={error()} /> : null}
      <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
        <Button
          id="scan-start"
          primary
          icon="play"
          label={busy() ? "Starting…" : "Start scan"}
          disabled={busy()}
          press={() => void go()}
        />
      </View>
    </Part>
  );
}
