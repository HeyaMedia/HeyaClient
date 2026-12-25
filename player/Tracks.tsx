import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { describe, failure, sessionVersion } from "../api/client";
import {
  type Candidate,
  type SubtitleAction,
  type SubtitleResponse,
  subtitles,
  type SubtitleTarget,
} from "../api/subtitles";
import { Tap } from "../components/Controls";
import { ink, radius, type } from "../theme";

const explanations: Record<string, string> = {
  // An administrator reads this too, and can go there.
  not_configured:
    "Ask the server owner to add an OpenSubtitles account under Administration, Metadata.",
  not_allowed: "Your account may not download subtitles. Ask the server owner.",
  credentials_rejected:
    "Ask the server owner to check the OpenSubtitles account under Administration, Metadata.",
  missing_identity:
    "Ask the server owner to match this movie or numbered episode to TMDB or IMDb first.",
  unavailable: "Subtitle lookup is unavailable. Try again later.",
  expired: "This choice expired. Search again to see current matches.",
  invalid_subtitle: "This subtitle could not be read. Search again and choose another release.",
  cache_full: "The server subtitle cache is full. Try again later.",
};
const wait = (seconds: number) => {
  const minutes = Math.ceil(seconds / 60);
  return seconds < 90
    ? seconds + (seconds === 1 ? " second" : " seconds")
    : minutes < 90
    ? minutes + " minutes"
    : Math.ceil(minutes / 60) + " hours";
};
const confidence = {
  file: "File fingerprint and title match",
  movie: "Movie ID matches. Timing may differ.",
  episode: "Series, season and episode match. Timing may differ.",
};

function Choice(
  p: { id: string; label: string; note?: string; selected?: boolean; press: () => void },
) {
  return (
    <Tap
      id={p.id}
      label={p.note ? `${p.label}. ${p.note}` : p.label}
      selected={p.selected}
      press={p.press}
      style={{
        minHeight: 44,
        // In line with the tracks above.
        paddingVertical: 12,
        paddingHorizontal: 14,
        gap: 4,
        borderRadius: radius.button,
        backgroundColor: p.selected ? ink.selected : ink.clear,
      }}
    >
      <Text style={[type.label, { color: p.selected ? ink.accent : ink.text }]}>{p.label}</Text>
      {p.note ? <Text style={type.meta}>{p.note}</Text> : null}
    </Tap>
  );
}

type Ready = Extract<SubtitleResponse, { state: "ready" }>;

const same = (a: SubtitleTarget, b: SubtitleTarget) =>
  "playback" in a
    ? "playback" in b && a.playback === b.playback
    : "item" in b && a.item === b.item && a.file === b.file;

/** Asks the provider only when someone presses it. */
export function FindSubtitles(
  p: { target: SubtitleTarget; select: (track: number) => void },
) {
  const ready = signal<Ready | undefined>(undefined);
  const language = signal("");
  const picking = signal(false);
  const impaired = signal(false);
  const forced = signal(false);
  const results = signal<Candidate[]>([]);
  const message = signal("");
  const pending = signal("");
  let generation = 0;
  function clear() {
    results.set([]);
    message.set("");
  }
  effect(() => {
    sessionVersion();
    void p.target;
    generation++;
    untracked(() => {
      ready.set(undefined);
      pending.set("");
      picking.set(false);
      clear();
    });
  });
  cleanup(() => {
    generation++;
  });

  async function run(action: SubtitleAction) {
    if (pending()) return;
    const mine = ++generation;
    const target = p.target;
    const login = untracked(sessionVersion);
    const valid = () =>
      mine === generation && login === untracked(sessionVersion) && same(target, p.target);
    clear();
    pending.set(
      action.action === "status"
        ? "Checking availability…"
        : action.action === "search"
        ? "Finding subtitles…"
        : "Getting subtitles…",
    );
    try {
      const answer = await subtitles(target, action);
      if (!valid()) return;
      switch (answer.state) {
        case "ready":
          language.set(answer.preferred);
          ready.set(answer);
          break;
        case "matches":
          results.set(answer.candidates);
          if (!answer.candidates.length) {
            message.set("No matching releases. Try a different language or selection.");
          }
          break;
        case "acquired":
          message.set(
            answer.remaining == null ? "This file had the subtitle already." : "Downloaded.",
          );
          p.select(answer.track);
          break;
        case "limited":
          message.set(
            (answer.share
              ? "You have used your downloads for today."
              : answer.quota
              ? "The server has used its downloads for today."
              : "Too many requests.") + " Try again in " + wait(answer.retry_seconds) + ".",
          );
          break;
        case "disabled":
          ready.set(undefined);
          message.set(explanations[answer.reason] ?? explanations.unavailable);
          break;
        case "failed":
          message.set(explanations[answer.reason] ?? explanations.unavailable);
          break;
      }
    } catch (error) {
      if (valid()) {
        message.set(
          failure(error).status === 404
            ? "Subtitle lookup is unavailable for this title."
            : describe(error),
        );
      }
    } finally {
      if (valid()) pending.set("");
    }
  }
  return (
    <View style={{ gap: 4 }}>
      {pending() ? <Text style={type.meta}>{pending()}</Text> : !ready()
        ? (
          <Choice
            id="subtitle-find"
            label="Find subtitles"
            note="OpenSubtitles"
            press={() => void run({ action: "status" })}
          />
        )
        : picking()
        ? (
          <View>
            <Choice
              id="subtitle-language-back"
              label="Back to search"
              press={() => picking.set(false)}
            />
            <Each of={ready()?.languages ?? []} key={(item) => item.code}>
              {(item) => (
                <Choice
                  id={"subtitle-language-" + item().code}
                  label={item().label}
                  selected={language() === item().code}
                  press={() => {
                    language.set(item().code);
                    clear();
                    picking.set(false);
                  }}
                />
              )}
            </Each>
          </View>
        )
        : (
          <View style={{ gap: 4 }}>
            <Choice
              id="subtitle-language"
              label={"Language · " + ready()?.languages.find((l) => l.code === language())?.label}
              press={() => picking.set(true)}
            />
            <Choice
              id="subtitle-sdh"
              label={"Hearing impaired · " + (impaired() ? "Yes" : "No")}
              selected={impaired()}
              press={() => {
                clear();
                impaired.set(!impaired());
              }}
            />
            <Choice
              id="subtitle-forced"
              label={"Forced only · " + (forced() ? "Yes" : "No")}
              selected={forced()}
              press={() => {
                clear();
                forced.set(!forced());
              }}
            />
            <Choice
              id="subtitle-search"
              label="Search OpenSubtitles"
              note="Send the title ID and file fingerprint."
              press={() =>
                void run({
                  action: "search",
                  language: language(),
                  hearing_impaired: impaired(),
                  forced: forced(),
                })}
            />
            {results().length
              ? (
                <Text style={type.meta}>
                  Choose a release to download and use. Each request counts toward the server quota.
                </Text>
              )
              : null}
            <Each of={results()} key={(item) => item.choice}>
              {(item, index) => (
                <Choice
                  id={"subtitle-result-" + index()}
                  label={item().release || `Release ${index() + 1}`}
                  note={`${confidence[item().confidence]} · ${item().downloads} downloads${
                    item().trusted ? " · Trusted" : ""
                  }`}
                  press={() => void run({ action: "acquire", choice: item().choice })}
                />
              )}
            </Each>
          </View>
        )}
      {message() ? <Text style={type.meta}>{message()}</Text> : null}
    </View>
  );
}
