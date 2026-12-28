// The titles a person is best known for, with those outside the library.
import { signal, Text, untracked, View } from "nsh";
import { plural, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { hydrate } from "../api/catalog";
import { describe } from "../api/client";
import type { KnownForTitle } from "../api/person";
import { leadArtist, type Playable } from "../library";
import { openTitle } from "../store";
import { compact, ink, radius, rounding, type } from "../theme";
import { ArtView, Tap } from "./Controls";
import { Rail } from "./Layout";
import { RequestButton, useRequests } from "./RequestButton";
import { notify } from "./Toast";

const opening = signal("");
/** Opens a title of the library by its ID, and says so when that fails. */
export async function openById(id: string) {
  if (untracked(opening)) return;
  opening.set(id);
  try {
    const title = (await hydrate([id])).titlesOn("results")[0];
    if (title) openTitle(title);
    else notify(t("This title is no longer in your libraries."));
  } catch (e) {
    notify(describe(e));
  } finally {
    opening.set("");
  }
}

/** Opens the page of who performs a song. */
export function openArtistOf(item: Playable) {
  const lead = leadArtist(item);
  if (lead && lead.id !== item.artist?.id) void openById(lead.id);
  else if (item.artist) openTitle(item.artist);
}

function Known(p: { item: KnownForTitle; width: number }) {
  const owned = !!p.item.item_id;
  const part = p.item.character || fromServer(p.item.job) || "";
  const label = [p.item.title, p.item.year, part, owned ? "" : t("not in your library")]
    .filter(Boolean).join(", ");
  const body = (
    <View style={{ width: p.width, gap: 8 }}>
      <View
        style={{
          height: Math.round(p.width * 1.5),
          ...rounding.art,
          overflow: "hidden",
          opacity: owned ? 1 : 0.55,
        }}
      >
        <ArtView
          src={p.item.image ?? undefined}
          radius={radius.art}
          fallback={p.item.title}
        />
      </View>
      <View style={{ gap: 2 }}>
        <Text style={[type.label, { numberOfLines: 1, color: owned ? ink.text : ink.secondary }]}>
          {p.item.title}
        </Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {[p.item.year, part].filter(Boolean).join("  ·  ")}
        </Text>
      </View>
    </View>
  );
  return owned
    ? (
      <Tap
        id={"known-" + p.item.tmdb_id}
        label={label}
        press={() => void openById(p.item.item_id!)}
        style={{ ...rounding.art }}
      >
        {body}
      </Tap>
    )
    : (
      <View style={{ width: p.width, gap: 8, alignItems: "flex-start" }}>
        <View testID={"known-" + p.item.tmdb_id} accessible accessibilityLabel={label}>{body}</View>
        <RequestButton
          id={p.item.kind + "-" + p.item.tmdb_id}
          title={p.item.title}
          wanted={{ kind: p.item.kind, tmdb_id: p.item.tmdb_id }}
        />
      </View>
    );
}

export function KnownFor(p: { items: KnownForTitle[] }) {
  useRequests();
  const width = () => compact() ? 112 : 140;
  const here = () => p.items.filter((i) => i.item_id).length;
  return (
    <Rail
      title={t("Known for")}
      id="known-for"
      note={plural(
        p.items.length,
        "{here} of {n} in your library",
        "{here} of {n} in your library",
        { here: here() },
      )}
      items={p.items}
      itemWidth={width()}
      keyOf={(i) => i.kind + i.tmdb_id}
      cell={(i) => <Known item={i} width={width()} />}
    />
  );
}
