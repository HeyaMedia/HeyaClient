// Who plays what now: a card for each stream with its artwork, its place in
// the title and how the server delivers it. Dashboard and Streaming share it.
import { bitrate } from "../../library";
import { signal, Text, untracked, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import { ink, radius, rounding, row, slab, type } from "../../theme";
import { ArtView, Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { describe } from "../../api/client";
import * as admin from "../../api/admin";
import type { Playback } from "../../api/admin";
import { type Live } from "../../api/live";
import type { SymbolName } from "../../components/Icon";
import { Badge, confirmation, Field, Meter, narrow, Notice, type outcome } from "./parts";
import { bytes, playbackAction, problem, reason, when } from "./format";

const icons: Record<string, SymbolName> = {
  movie: "movie",
  episode: "tv",
  track: "music",
  audiobook: "headphones",
  podcast_episode: "podcast",
};
const square = (s: Playback) => !["movie", "episode"].includes(s.entity_kind ?? "movie");
const cover = (s: Playback) =>
  s.art_id
    ? "/v1/items/" + s.art_id + "/artwork/" + (square(s) ? "cover" : "poster") + "?w=320"
    : undefined;

/** The delivered format: "HLS · H264 1080p · AAC 2 ch · 6 Mbit/s". */
function describePlan(p: Playback) {
  const media = p.plan.output;
  if (!media && p.plan.action !== "direct") return t("Waiting for output details");
  const { container, video_codec, height, audio_codec, channels, kbps } = media ?? p.plan;
  return [
    container === "mpegts" ? "HLS" : container.toUpperCase(),
    video_codec ? video_codec.toUpperCase() + (height ? " " + height + "p" : "") : "",
    audio_codec
      ? audio_codec.toUpperCase() + (channels ? (" " + t("{n} ch", { n: channels })) : "")
      : "",
    kbps ? bitrate(kbps * 1000) : "",
    p.plan.tone_map ? t("tone mapped") : "",
    p.plan.action === "transcode" && p.plan.deinterlace ? t("deinterlaced") : "",
  ].filter(Boolean).join(" · ");
}

const clock = (ms: number) => {
  const all = Math.floor(ms / 1000);
  const hours = Math.floor(all / 3600);
  const rest = String(all % 60).padStart(2, "0");
  const minutes = Math.floor(all / 60) % 60;
  return hours ? hours + ":" + String(minutes).padStart(2, "0") + ":" + rest : minutes + ":" + rest;
};

interface Actions {
  stop: (s: Playback) => void;
  pause: (s: Playback) => void;
  message: (s: Playback) => void;
}
const who = (s: Playback) =>
  s.client_name ? t("{user} on {client}", { user: s.username, client: s.client_name }) : s.username;

/** A server before 0.1.14 knows it only of apps that take commands. */
const paused = (s: Playback) => s.paused ?? s.player?.paused === true;

function Stream(p: { s: Playback; actions: Actions }) {
  const reachable = () => !!p.s.player;
  const held = () => paused(p.s);
  const about = () => (p.s.title || t("Unknown title")) + ", " + p.s.username;
  const place = () => p.s.position_ms ?? undefined;
  const length = () => p.s.plan.duration_ms;
  return (
    <View
      testID={"stream-" + p.s.id}
      style={[row, {
        flexGrow: 1,
        flexBasis: narrow() ? 280 : 440,
        maxWidth: 640,
        minWidth: 0,
        gap: 16,
        padding: 14,
        alignItems: "stretch",
        ...rounding.card,
        backgroundColor: ink.surface,
        ...slab(),
        borderWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <View style={{ width: 84, height: square(p.s) ? 84 : 126 }}>
        <ArtView
          src={cover(p.s)}
          radius={radius.art}
          fallbackIcon={icons[p.s.entity_kind ?? ""] ?? "play"}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 9, justifyContent: "space-between" }}>
        <View style={[row, { gap: 10, alignItems: "flex-start" }]}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={[type.title, { numberOfLines: 1 }]}>
              {p.s.title || t("Unknown title")}
            </Text>
            <Text style={[type.meta, { numberOfLines: 1 }]}>
              {[p.s.parent_title, p.s.username, p.s.client_name].filter(Boolean).join(" · ")}
            </Text>
          </View>
          {held() ? <Badge label={t("Paused")} tone="quiet" /> : null}
        </View>
        <View style={{ gap: 5 }}>
          {place() !== undefined && length()
            ? (
              <>
                <Meter label={t("Place in the title")} fraction={place()! / length()} />
                <View style={[row, { justifyContent: "space-between" }]}>
                  <Text style={[type.time, { fontSize: 11 }]}>{clock(place()!)}</Text>
                  <Text style={[type.time, { fontSize: 11, color: ink.muted }]}>
                    {clock(length())}
                  </Text>
                </View>
              </>
            )
            : null}
        </View>
        <View style={{ gap: 5 }}>
          <View style={[row, { gap: 8, rowGap: 5, flexWrap: "wrap" }]}>
            <Badge
              id={"playback-action-" + p.s.id}
              label={playbackAction(p.s.plan.action)[0]}
              tone={playbackAction(p.s.plan.action)[1]}
            />
            {p.s.error_code ? <Badge label={problem(p.s.error_code)} tone="poor" /> : null}
            {p.s.plan.reasons.length
              ? (
                <Text style={[type.meta, { fontSize: 12 }]}>
                  {t("Because of {reasons}", { reasons: p.s.plan.reasons.map(reason).join(", ") })}
                </Text>
              )
              : null}
          </View>
          <Text style={[type.meta, { fontSize: 12, color: ink.secondary }]}>
            {describePlan(p.s)}
          </Text>
          <Text style={[type.meta, { fontSize: 12 }]}>
            {[
              // A song that the app kept on its disk plays without a byte from the server.
              p.s.delivered_bytes
                ? t("{delivered} sent", { delivered: bytes(p.s.delivered_bytes) })
                : place()
                ? t("Plays from this device")
                : "",
              p.s.last_segment_kbps != null
                ? t("{lastSegmentKbps} now", {
                  lastSegmentKbps: bitrate(p.s.last_segment_kbps * 1000),
                })
                : "",
              p.s.seeks ? plural(p.s.seeks, "{n} seek", "{n} seeks") : "",
              [p.s.decoder, p.s.encoder].filter(Boolean).join(" → "),
            ].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <View style={[row, { gap: 6, flexWrap: "wrap", marginLeft: -12 }]}>
          {reachable()
            ? (
              <>
                <Button
                  small
                  quiet
                  id={"pause-playback-" + p.s.id}
                  icon={held() ? "play" : "pause"}
                  label={held() ? t("Resume") : t("Pause")}
                  about={about()}
                  press={() => p.actions.pause(p.s)}
                />
                <Button
                  small
                  quiet
                  id={"message-playback-" + p.s.id}
                  label={t("Message")}
                  about={about()}
                  press={() => p.actions.message(p.s)}
                />
              </>
            )
            : null}
          <Button
            small
            quiet
            id={"stop-playback-" + p.s.id}
            icon="close"
            label={t("Stop")}
            about={about()}
            press={() => p.actions.stop(p.s)}
          />
        </View>
      </View>
    </View>
  );
}

function Message(p: { s: Playback; close: () => void; sent: () => void }) {
  const text = signal("");
  const busy = signal(false);
  const error = signal("");
  async function send() {
    const body = untracked(text).trim();
    if (!body) return error.set(t("Write a message first."));
    busy.set(true);
    error.set("");
    try {
      await admin.commandPlayback(p.s.id, { command: "message", text: body });
      p.sent();
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Send a message")}
      title={t("Send a message")}
      closeId="close-message"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {t("It shows on the screen of {s} for a minute.", { s: who(p.s) })}
        </Text>
        <Field
          id="message-text"
          label={t("Message")}
          value={text()}
          change={(v) => text.set(v.slice(0, 300))}
          placeholder={t("For example, The server restarts in ten minutes.")}
          submit={() => void send()}
        />
        {error() ? <Notice id="message-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="message-send"
            primary
            label={busy() ? t("Sending…") : t("Send")}
            disabled={busy()}
            press={() => void send()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** The cards of all streams, with a confirmed stop. */
export function Playing(p: {
  sessions: Live<Playback[]>;
  say: ReturnType<typeof outcome>;
}) {
  const confirm = confirmation();
  const stop = (s: Playback) =>
    confirm.ask({
      title: t("Stop playback"),
      text: sentences(
        t("Stop {title} for {who}, started {time}?", {
          title: s.title ? "“" + s.title + "”" : t("playback"),
          who: who(s),
          time: when(s.created_at),
        }),
        t("It can go on for a few seconds."),
      ),
      action: t("Stop playback"),
      run: async () => {
        await admin.stopPlayback(s.id);
        p.say.say(t("Stopped playback for {username}.", { username: s.username }));
        await p.sessions.refresh();
      },
    });
  const writing = signal<Playback | null>(null);
  async function pause(s: Playback) {
    const held = paused(s);
    try {
      await admin.commandPlayback(s.id, { command: held ? "play" : "pause" });
      p.say.say(
        held
          ? t("Playback of {who} resumes.", { who: who(s) })
          : t("Playback of {who} is paused.", { who: who(s) }),
      );
      // The player reports its new state a moment after it obeys.
      setTimeout(() => void p.sessions.refresh(), 900);
    } catch (e) {
      p.say.say(describe(e), "poor");
    }
  }
  const actions: Actions = {
    stop,
    pause: (s) => void pause(s),
    message: (s) => writing.set(s),
  };
  return (
    <View>
      <View
        testID="playback-table"
        style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}
      >
        <Each of={p.sessions.data() ?? []} key={(s) => s.id}>
          {(s) => <Stream s={s()} actions={actions} />}
        </Each>
      </View>
      {writing()
        ? (
          <Message
            s={writing()!}
            close={() => writing.set(null)}
            sent={() =>
              p.say.say(
                t("The message is on its way to {writing}.", { writing: who(untracked(writing)!) }),
              )}
          />
        )
        : null}
      {confirm.view()}
    </View>
  );
}
