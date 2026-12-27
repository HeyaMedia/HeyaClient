// A cover for a playlist that the server's AI provider paints. Nothing changes until it is kept.
import { cleanup, Image, signal, Text, untracked, View } from "nsh";
import { capitals, t } from "../i18n";
import { aiTrouble } from "../api/aiTrouble";
import { failure, paint, upload } from "../api/client";
import { type Playlist, playlistSection } from "../api/playlists";
import { Field, Notice } from "../pages/admin/parts";
import { center, ink, rounding, row, type } from "../theme";
import { Button } from "./Controls";
import { Modal } from "./Modal";
import { notify } from "./Toast";

export function PaintCover(p: { list: Playlist; close: () => void }) {
  const { id, name } = untracked(() => p.list);
  const path = "/v1/playlists/" + encodeURIComponent(id) + "/cover";
  const wish = signal("");
  const picture = signal<{ file: Blob; url: string } | null>(null);
  const busy = signal<"" | "painting" | "saving">("");
  const error = signal("");
  const stop = new AbortController();
  const drop = () => {
    const old = untracked(picture);
    if (old) URL.revokeObjectURL(old.url);
  };
  cleanup(() => {
    stop.abort();
    drop();
  });
  async function make() {
    if (untracked(busy)) return;
    busy.set("painting");
    error.set("");
    try {
      const file = await paint(path + "/suggestion", {
        wish: untracked(wish).trim().slice(0, 300) || null,
      }, stop.signal);
      if (stop.signal.aborted) return;
      drop();
      picture.set({ file, url: URL.createObjectURL(file) });
    } catch (e) {
      if (!stop.signal.aborted) error.set(aiTrouble(failure(e).code));
    } finally {
      busy.set("");
    }
  }
  async function keep() {
    const made = untracked(picture);
    if (!made || untracked(busy)) return;
    busy.set("saving");
    error.set("");
    try {
      await upload(path, made.file);
      await playlistSection.load();
      notify(t("{name} has a new cover.", { name }), { tone: "good" });
      p.close();
    } catch (e) {
      error.set(t("Could not change the cover. {describe}", { describe: failure(e).message }));
    } finally {
      busy.set("");
    }
  }
  return (
    <Modal
      form
      label={t("Paint a cover")}
      title={name}
      eyebrow={capitals(t("Paint a cover"))}
      closeId="close-paint-cover"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <View
          style={[center, {
            alignSelf: "center",
            width: 260,
            height: 260,
            ...rounding.card,
            overflow: "hidden",
            backgroundColor: ink.surface,
          }]}
        >
          {picture()
            ? (
              <Image
                testID="painted-cover"
                accessibilityLabel={t("The new cover")}
                src={picture()!.url}
                style={{ width: 260, height: 260, opacity: busy() === "painting" ? 0.35 : 1 }}
              />
            )
            : (
              <Text style={[type.meta, { textAlign: "center", paddingHorizontal: 24 }]}>
                {busy() === "painting"
                  ? t("Painting. This can take a minute…")
                  : t("You see the picture first, and then keep it or not.")}
              </Text>
            )}
        </View>
        <Field
          id="paint-wish"
          label={t("What should it show? (optional)")}
          placeholder={t("For example, a lighthouse at night")}
          value={wish()}
          change={(v) => wish.set(v.slice(0, 300))}
          submit={() => void make()}
        />
        <Text style={[type.meta, { lineHeight: 19 }]}>
          {t(
            "The name of the playlist, its genres, its decade and your wish go to the AI provider of this server. Songs and artists do not. Each picture costs a cent or more.",
          )}
        </Text>
        {error() ? <Notice id="paint-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            id="paint-start"
            primary={!picture()}
            label={busy() === "painting"
              ? t("Painting…")
              : picture()
              ? t("Paint another")
              : t("Paint")}
            disabled={!!busy()}
            press={() => void make()}
          />
          {picture()
            ? (
              <Button
                id="paint-keep"
                primary
                label={busy() === "saving" ? t("Saving…") : t("Keep this cover")}
                disabled={!!busy()}
                press={() => void keep()}
              />
            )
            : null}
        </View>
      </View>
    </Modal>
  );
}
