import { Text, View } from "nsh";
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
              text={(p.state.loaded ? "Could not refresh your " : "Could not load your ") +
                p.noun + ". " + listenProblem(p.state.error)}
              action={
                <Retry
                  small
                  id={p.id + "-retry"}
                  icon="restart"
                  label="Retry"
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
            {"LOADING " + p.noun.toUpperCase() + "…"}
          </Text>
        )
        : null}
    </>
  );
}
