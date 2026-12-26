import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { later, plural, said, sentences, t } from "../i18n";
import { fromServer } from "../i18n/server";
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
  not_configured: later(
    "Ask the server owner to add an OpenSubtitles account under Administration, Metadata.",
  ),
  not_allowed: later("Your account may not download subtitles. Ask the server owner."),
  credentials_rejected: later(
    "Ask the server owner to check the OpenSubtitles account under Administration, Metadata.",
  ),
  missing_identity: later(
    "Ask the server owner to match this movie or numbered episode to TMDB or IMDb first.",
  ),
  unavailable: later("Subtitle lookup is unavailable. Try again later."),
  expired: later("This choice expired. Search again to see current matches."),
  invalid_subtitle: later(
    "This subtitle could not be read. Search again and choose another release.",
  ),
  cache_full: later("The server subtitle cache is full. Try again later."),
};
const wait = (seconds: number) => {
  const minutes = Math.ceil(seconds / 60);
  return seconds < 90
    ? plural(seconds, "{n} second", "{n} seconds")
    : minutes < 90
    ? plural(minutes, "{n} minutes", "{n} minutes")
    : plural(Math.ceil(minutes / 60), "{n} hours", "{n} hours");
};
const confidence = {
  file: later("File fingerprint and title match"),
  movie: later("Movie ID matches. Timing may differ."),
  episode: later("Series, season and episode match. Timing may differ."),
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
        ? t("Checking availability…")
        : action.action === "search"
        ? t("Finding subtitles…")
        : t("Getting subtitles…"),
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
            message.set(t("No matching releases. Try a different language or selection."));
          }
          break;
        case "acquired":
          message.set(
            answer.remaining == null ? t("This file had the subtitle already.") : t("Downloaded."),
          );
          p.select(answer.track);
          break;
        case "limited":
          message.set(
            sentences(
              answer.share
                ? t("You have used your downloads for today.")
                : answer.quota
                ? t("The server has used its downloads for today.")
                : t("Too many requests."),
              t("Try again in {time}.", { time: wait(answer.retry_seconds) }),
            ),
          );
          break;
        case "disabled":
          ready.set(undefined);
          message.set(said(explanations[answer.reason]) ?? said(explanations.unavailable));
          break;
        case "failed":
          message.set(said(explanations[answer.reason]) ?? said(explanations.unavailable));
          break;
      }
    } catch (error) {
      if (valid()) {
        message.set(
          failure(error).status === 404
            ? t("Subtitle lookup is unavailable for this title.")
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
            label={t("Find subtitles")}
            note="OpenSubtitles"
            press={() => void run({ action: "status" })}
          />
        )
        : picking()
        ? (
          <View>
            <Choice
              id="subtitle-language-back"
              label={t("Back to search")}
              press={() => picking.set(false)}
            />
            <Each of={ready()?.languages ?? []} key={(item) => item.code}>
              {(item) => (
                <Choice
                  id={"subtitle-language-" + item().code}
                  label={fromServer(item().label)}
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
              label={t("Language · {label}", {
                label: fromServer(ready()?.languages.find((l) => l.code === language())?.label) ??
                  "",
              })}
              press={() => picking.set(true)}
            />
            <Choice
              id="subtitle-sdh"
              label={impaired() ? t("Hearing impaired · Yes") : t("Hearing impaired · No")}
              selected={impaired()}
              press={() => {
                clear();
                impaired.set(!impaired());
              }}
            />
            <Choice
              id="subtitle-forced"
              label={forced() ? t("Forced only · Yes") : t("Forced only · No")}
              selected={forced()}
              press={() => {
                clear();
                forced.set(!forced());
              }}
            />
            <Choice
              id="subtitle-search"
              label={t("Search OpenSubtitles")}
              note={t("Send the title ID and file fingerprint.")}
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
                  {t(
                    "Choose a release to download and use. Each request counts toward the server quota.",
                  )}
                </Text>
              )
              : null}
            <Each of={results()} key={(item) => item.choice}>
              {(item, index) => (
                <Choice
                  id={"subtitle-result-" + index()}
                  label={item().release || t("Release {index}", { index: index() + 1 })}
                  note={item().trusted
                    ? plural(
                      item().downloads,
                      "{confidence} · {n} downloads · Trusted",
                      "{confidence} · {n} downloads · Trusted",
                      { confidence: said(confidence[item().confidence]) },
                    )
                    : plural(
                      item().downloads,
                      "{confidence} · {n} downloads",
                      "{confidence} · {n} downloads",
                      { confidence: said(confidence[item().confidence]) },
                    )}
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
