// Administration › Metadata: whether the OpenSubtitles account answers, on request.
import { signal, untracked, View } from "nsh";
import { row } from "../../theme";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { Notice, Part } from "./parts";
import { plural, span, type Tone } from "./format";

const problems: Record<string, string> = {
  credentials_rejected:
    "OpenSubtitles rejected the sign-in. Check the account's name and password.",
  limited: "OpenSubtitles limits requests right now. Try again in a minute.",
  unavailable: "OpenSubtitles does not answer. Try again later.",
};

function answer(account: admin.SubtitleAccount): [string, Tone] {
  if (!account.configured) {
    return ["The metadata service has no OpenSubtitles account for this server.", "fair"];
  }
  if (!account.working) {
    return [problems[account.error ?? ""] ?? "The OpenSubtitles account does not work.", "poor"];
  }
  const left = account.downloads_left;
  const reset = account.reset_seconds;
  return [
    [
      "The account works.",
      left == null ? "" : plural(left, "download") + " left.",
      left == null || reset == null ? "" : "The count starts again in " + span(reset) + ".",
    ].filter(Boolean).join(" "),
    left === 0 ? "fair" : "good",
  ];
}

export function SubtitleAccount() {
  const busy = signal(false);
  const said = signal<[string, Tone] | null>(null);
  async function check() {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      said.set(answer(await admin.subtitleAccount()));
    } catch (e) {
      said.set([describe(e), "poor"]);
    } finally {
      busy.set(false);
    }
  }
  return (
    <Part title="OpenSubtitles" note="The account that downloads subtitles.">
      {said() ? <Notice id="subtitle-account" text={said()![0]} tone={said()![1]} /> : null}
      <View style={row}>
        <Button
          small
          id="check-subtitle-account"
          label={busy() ? "Checking…" : "Check the account"}
          disabled={busy()}
          press={() => void check()}
        />
      </View>
    </Part>
  );
}
