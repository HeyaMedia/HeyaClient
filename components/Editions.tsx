import { computed, signal, Text, View } from "nsh";
import type { Schema } from "../api/client";
import { resolveTracks } from "../api/people";
import type { Playable } from "../library";
import { trackId } from "../store";
import { ink, radius, row, type } from "../theme";
import { Button, Tap } from "./Controls";
import { Section } from "./Details";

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

const songs = (e: AlbumEdition) => e.track_count + (e.track_count === 1 ? " track" : " tracks");
export const editionKey = (e: AlbumEdition) => e.release_id ?? e.album_id;

/** The songs of an edition, each with the edition's own file. `known` saves reading them again. */
export async function editionTracks(edition: AlbumEdition, known: Playable[]) {
  const have = new Map(known.map((item) => [trackId(item), item]));
  const missing = edition.tracks.map((t) => t.track_id).filter((id) => !have.has(id));
  for (const item of missing.length ? await resolveTracks(missing) : []) {
    have.set(trackId(item), item);
  }
  return edition.tracks.flatMap((t) => {
    const item = have.get(t.track_id);
    return item ? [{ ...item, editionFile: t.file_id }] : [];
  });
}

/** More editions than this fold, so that they do not push the songs away. */
const folded = 3;

/** The releases of this album on the server, best first. Choosing one shows and plays it. */
export function Editions(p: {
  editions: AlbumEdition[];
  /** The key of the edition that shows. */
  shown: string;
  /** The songs of the whole album, when that is not one edition. */
  whole?: number;
  /** Without an edition: the whole album. */
  choose: (edition?: AlbumEdition) => void;
}) {
  const several = computed(() => p.editions.length > 1);
  const all = signal(false);
  const listed = computed(() =>
    all() ? p.editions : p.editions.filter((e, i) => i < folded || editionKey(e) === p.shown)
  );
  const more = computed(() => p.editions.length - listed().length);
  return (
    <>
      {several()
        ? (
          <Section mono title="Editions" count={p.editions.length}>
            <View testID="album-editions" style={{ gap: 8 }}>
              {p.whole
                ? (
                  <Choice
                    id="edition-all"
                    on={!p.shown}
                    press={() => p.choose()}
                    title="Everything"
                    note={"The songs of every edition  ·  " + p.whole +
                      " tracks  ·  Plays by default"}
                  />
                )
                : null}
              <Each of={listed()} key={editionKey}>
                {(e) => (
                  <Choice
                    id={"edition-" + editionKey(e())}
                    on={p.shown === editionKey(e())}
                    press={() => p.choose(e())}
                    title={[e().title, e().year].filter(Boolean).join("  ·  ")}
                    note={[
                      e().media,
                      e().label,
                      songs(e()),
                      e().preferred && !p.whole ? "Plays by default" : "",
                    ].filter(Boolean).join("  ·  ")}
                    quality={editionQuality(e().quality)}
                    lossless={e().quality.lossless}
                  />
                )}
              </Each>
              {more()
                ? (
                  <View style={{ alignSelf: "flex-start" }}>
                    <Button
                      small
                      id="editions-more"
                      label={"Show " + more() + " more"}
                      press={() => all.set(true)}
                    />
                  </View>
                )
                : null}
            </View>
          </Section>
        )
        : null}
    </>
  );
}

function Choice(p: {
  id: string;
  on: boolean;
  press: () => void;
  title: string;
  note: string;
  quality?: string;
  lossless?: boolean;
}) {
  return (
    <Tap
      id={p.id}
      label={[p.title, p.note, p.quality].filter(Boolean).join(", ")}
      selected={p.on}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[row, {
        gap: 14,
        minHeight: 62,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: radius.button,
        borderWidth: 1,
        borderColor: p.on ? ink.accent : ink.rule,
        backgroundColor: p.on ? ink.selected : ink.surface,
      }]}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.title}</Text>
        <Text style={type.meta}>{p.note}</Text>
      </View>
      {p.quality
        ? (
          <Text style={[type.mono, { color: p.lossless ? ink.accent : ink.muted }]}>
            {p.quality}
          </Text>
        )
        : null}
    </Tap>
  );
}
