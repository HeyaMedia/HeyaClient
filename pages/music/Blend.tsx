// A mix that two people share, from what both of them play. One asks, the other
// agrees, and either can end it.
import { computed, effect, type JSX, signal, Text, untracked, View } from "nsh";
import { capitals, t } from "../../i18n";
import { agreeBlend, askBlend, type Blend, blends, endBlend } from "../../api/blends";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { ink, rounding, row, type } from "../../theme";
import { Notice } from "../admin/parts";
import { openMix } from "./Mix";

const quiet = () => 0;
const useBlends = () => live(blends, quiet);

const Line = (p: { id: string; name: string; note: string; children: JSX.Element }) => (
  <View
    testID={p.id}
    style={[row, {
      gap: 10,
      flexWrap: "wrap",
      paddingVertical: 10,
      paddingHorizontal: 14,
      ...rounding.button,
      borderWidth: 1,
      borderColor: ink.rule,
    }]}
  >
    <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
      <Text style={type.label}>{p.name}</Text>
      {p.note ? <Text style={type.meta}>{p.note}</Text> : null}
    </View>
    {p.children}
  </View>
);

/** Who shares a mix with you, who asked, and who can be asked. */
function BlendDialog(p: { ready: (mix: string) => boolean; close: () => void }) {
  const state = useBlends();
  const busy = signal(false);
  const problem = signal("");
  const shared = computed(() => state.data()?.blends ?? []);
  const people = computed(() => state.data()?.people ?? []);
  const act = async (run: () => Promise<unknown>) => {
    if (untracked(busy)) return;
    busy.set(true);
    problem.set("");
    try {
      await run();
    } catch (e) {
      problem.set(
        failure(e).code === "too_many_blends"
          ? t("You share as many mixes as this server allows. End one first.")
          : describe(e),
      );
    } finally {
      await state.refresh();
      busy.set(false);
    }
  };
  const note = (of: Blend) =>
    of.state === "waiting"
      ? t("Wants to share a mix with you")
      : of.state === "asked"
      ? t("Has not answered yet")
      : p.ready(of.mix_id)
      ? t("You share a mix")
      : t("No mix yet. Each of you needs five songs that the other can play too.");
  return (
    <Modal
      label={t("Mix with someone")}
      title={t("Mix with someone")}
      closeId="blend-close"
      close={p.close}
      width={560}
    >
      <View style={{ padding: 20, gap: 18 }}>
        <Text style={type.body}>
          {t(
            "A mix for two, from what you both play. It changes every day. Each of you sees songs that the other plays, so it starts only when both agree.",
          )}
        </Text>
        {problem() ? <Notice id="blend-problem" tone="poor" text={problem()} /> : null}
        {shared().length
          ? (
            <View style={{ gap: 8 }}>
              <Each of={shared()} key={(one) => one.id}>
                {(one) => (
                  <Line id={"blend-" + one().with.id} name={one().with.name} note={note(one())}>
                    <View style={[row, { gap: 8 }]}>
                      {one().state === "waiting"
                        ? (
                          <Button
                            small
                            primary
                            id={"blend-agree-" + one().with.id}
                            label={t("Agree")}
                            about={one().with.name}
                            disabled={busy()}
                            press={() =>
                              void act(() => agreeBlend(untracked(one).id))}
                          />
                        )
                        : one().state === "agreed" && p.ready(one().mix_id)
                        ? (
                          <Button
                            small
                            id={"blend-open-" + one().with.id}
                            label={t("Open")}
                            about={one().with.name}
                            press={() => {
                              const id = untracked(one).mix_id;
                              p.close();
                              openMix(id);
                            }}
                          />
                        )
                        : null}
                      <Button
                        small
                        quiet
                        id={"blend-end-" + one().with.id}
                        label={one().state === "waiting"
                          ? t("Decline")
                          : one().state === "asked"
                          ? t("Take back")
                          : t("End")}
                        about={one().with.name}
                        disabled={busy()}
                        press={() =>
                          void act(() =>
                            endBlend(untracked(one).id)
                          )}
                      />
                    </View>
                  </Line>
                )}
              </Each>
            </View>
          )
          : null}
        {people().length
          ? (
            <View style={{ gap: 8 }}>
              <Text role="header" style={type.mono}>{capitals(t("Ask someone"))}</Text>
              <Each of={people()} key={(one) => one.id}>
                {(one) => (
                  <Line id={"blend-person-" + one().id} name={one().name} note="">
                    <Button
                      small
                      id={"blend-ask-" + one().id}
                      label={t("Ask")}
                      about={one().name}
                      disabled={busy()}
                      press={() => void act(() => askBlend(untracked(one).id))}
                    />
                  </Line>
                )}
              </Each>
            </View>
          )
          : null}
        {!shared().length && !people().length
          ? (
            <Text style={type.meta}>
              {state.error() ? describe(state.error()) : state.data()
                ? t(
                  "Nobody can be asked. It needs another account on this server that plays music and takes invitations.",
                )
                : t("Loading…")}
            </Text>
          )
          : null}
      </View>
    </Modal>
  );
}

/** The button beside the mixes. A dot of words says when somebody waits for an answer. */
export function BlendButton(p: {
  /** Whether a mix is in the list of mixes. */
  ready: (mix: string) => boolean;
  /** The shared mixes are others now. */
  changed: () => void;
}) {
  const state = useBlends();
  const open = signal(false);
  const all = computed(() => state.data()?.blends ?? []);
  // Someone alone on a server has nobody to ask.
  const shown = computed(() => all().length > 0 || !!state.data()?.people.length);
  const waiting = computed(() => all().find((one) => one.state === "waiting")?.with.name);
  const agreed = computed(() =>
    state.data() && all().filter((one) => one.state === "agreed").map((one) => one.id).join()
  );
  let before: string | undefined;
  effect(() => {
    const now = agreed();
    if (now === undefined) return;
    if (before !== undefined && before !== now) untracked(p.changed);
    before = now;
  });
  return (
    <View>
      {shown()
        ? (
          <Button
            small
            quiet={!waiting()}
            id="blend-open"
            icon="user"
            label={waiting()
              ? t("{name} wants to share a mix", { name: waiting()! })
              : t("Mix with someone")}
            press={() => open.set(true)}
          />
        )
        : null}
      {open() ? <BlendDialog ready={p.ready} close={() => open.set(false)} /> : null}
    </View>
  );
}
