import { Text, View } from "nsh";
import { capitals, t } from "../i18n";
import { listenProblem } from "../api/radio";
import { Notice } from "../pages/admin/parts";
import { ink, inset, type } from "../theme";
import { Retry } from "./Retry";

/** Says that the saved stations or podcasts are loading, or why they did not come. */
export function ListenStatus(p: {
  /** What was asked for, as the listener calls it. */
  noun: "podcasts" | "stations";
  /** The start of the test IDs. */
  id: string;
  state: { loaded: boolean; error?: unknown };
  retry: () => void;
}) {
  return (
    <>
      {p.state.error
        ? (
          <View style={{ paddingHorizontal: inset(), paddingBottom: 18 }}>
            <Notice
              id={p.id + "-error"}
              tone={p.state.loaded ? "fair" : "poor"}
              text={p.state.loaded
                ? p.noun === "podcasts"
                  ? t("Could not refresh your podcasts. {error}", {
                    error: listenProblem(p.state.error),
                  })
                  : t("Could not refresh your stations. {error}", {
                    error: listenProblem(p.state.error),
                  })
                : p.noun === "podcasts"
                ? t("Could not load your podcasts. {error}", {
                  error: listenProblem(p.state.error),
                })
                : t("Could not load your stations. {error}", {
                  error: listenProblem(p.state.error),
                })}
              action={
                <Retry
                  small
                  id={p.id + "-retry"}
                  icon="restart"
                  label={t("Retry")}
                  press={p.retry}
                />
              }
            />
          </View>
        )
        : !p.state.loaded
        ? (
          <Text
            accessibilityState={{ busy: true }}
            style={[type.mono, {
              color: ink.accent,
              paddingHorizontal: inset(),
              paddingBottom: 18,
            }]}
          >
            {capitals(p.noun === "podcasts" ? t("Loading podcasts…") : t("Loading stations…"))}
          </Text>
        )
        : null}
    </>
  );
}
