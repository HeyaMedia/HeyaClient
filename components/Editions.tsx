import { computed, Text, View } from "nsh";
import type { Schema } from "../api/client";
import { hydrate } from "../api/catalog";
import { resolveTracks } from "../api/people";
import type { Artist } from "../model";
import { openAlbum, queueSourceForPage, start } from "../store";
import { ink, radius, row, type } from "../theme";
import { Button } from "./Controls";
import { Section } from "./Details";
import { notify } from "./Toast";

export type AlbumEdition = Schema["AlbumEdition"];

/** "FLAC 24/96", or "MP3 44.1 kHz" where the depth says nothing. */
export function editionQuality(q: AlbumEdition["quality"]) {
  const codec = (q.codec ?? "").split(" / ")
    .map((c) => c.startsWith("pcm_") ? "PCM" : c.toUpperCase()).join(" / ");
  const rate = q.sample_rate ? String(q.sample_rate / 1000) : "";
  return [
    codec,
    q.lossless && q.bit_depth && rate ? q.bit_depth + "/" + rate : rate ? rate + " kHz" : "",
  ].filter(Boolean).join(" ");
}

/**
 * Whether an edition can play as itself. The server picks the file of a track
 * that has several, so two editions of one track sound the same here.
 */
export function distinct(edition: AlbumEdition, all: AlbumEdition[]) {
  const others = new Set(
    all.filter((e) => e !== edition).flatMap((e) => e.tracks.map((t) => t.track_id)),
  );
  return edition.tracks.length > 0 && edition.tracks.every((t) => !others.has(t.track_id));
}

/** The other releases of this album on the server, best first. Nothing for a single one. */
export function Editions(p: { album: string; editions: AlbumEdition[] }) {
  const several = computed(() => p.editions.length > 1);
  async function play(edition: AlbumEdition) {
    const source = queueSourceForPage(edition.title);
    try {
      const items = await resolveTracks(edition.tracks.map((t) => t.track_id));
      if (items.length) start(items, 0, true, { source });
    } catch {
      notify("Could not load this edition.", { tone: "poor" });
    }
  }
  async function open(edition: AlbumEdition) {
    try {
      const [found] = (await hydrate([edition.album_id])).albumsOn("results");
      if (found) openAlbum(found.artist as Artist, found.album);
    } catch {
      notify("Could not open this edition.", { tone: "poor" });
    }
  }
  return (
    <>
      {several()
        ? (
          <Section mono title="Editions" count={p.editions.length}>
            <View testID="album-editions" style={{ gap: 8 }}>
              <Each of={p.editions} key={(e) => e.album_id + (e.release_id ?? "")}>
                {(e) => (
                  <View
                    style={[row, {
                      gap: 14,
                      minHeight: 62,
                      flexWrap: "wrap",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: radius.button,
                      borderWidth: 1,
                      borderColor: ink.rule,
                      backgroundColor: ink.surface,
                    }]}
                  >
                    <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
                      <Text style={[type.title, { numberOfLines: 1 }]}>
                        {[e().title, e().year].filter(Boolean).join("  ·  ")}
                      </Text>
                      <Text style={type.meta}>
                        {[
                          e().media,
                          e().label,
                          e().track_count + (e().track_count === 1 ? " track" : " tracks"),
                          e().preferred ? "Plays first" : "",
                        ].filter(Boolean).join("  ·  ")}
                      </Text>
                    </View>
                    <Text
                      style={[type.mono, { color: e().quality.lossless ? ink.accent : ink.muted }]}
                    >
                      {editionQuality(e().quality)}
                    </Text>
                    {distinct(e(), p.editions)
                      ? (
                        <Button
                          small
                          icon="play"
                          id={"edition-play-" + (e().release_id ?? e().album_id)}
                          label="Play"
                          press={() => void play(e())}
                        />
                      )
                      : null}
                    {e().album_id !== p.album
                      ? <Button small quiet label="Open" press={() => void open(e())} />
                      : null}
                  </View>
                )}
              </Each>
            </View>
          </Section>
        )
        : null}
    </>
  );
}
