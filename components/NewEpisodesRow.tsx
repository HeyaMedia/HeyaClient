// Home's row of the episodes that arrived in followed shows. A card opens its show.
import { computed, untracked, View } from "nsh";
import { newCount, newRows } from "../api/newEpisodes";
import { serverShows } from "../api/podcasts";
import { openSection, openTitle } from "../store";
import { cardWidth, width } from "../theme";
import { Card } from "./Cards";
import { Rail } from "./Layout";

type Row = ReturnType<typeof newRows>[number];

function open(show: Row["podcast"]) {
  openTitle(
    untracked(serverShows).find((known) => known.id === show.id) ?? {
      id: show.id,
      kind: "podcast",
      title: show.title,
      publisher: "",
      genres: [],
      summary: "",
      cover: show.image_url ?? "",
      episodes: [],
    },
  );
}

export function NewEpisodesRow() {
  const any = computed(() => newRows().length > 0);
  return (
    <View>
      {any()
        ? (
          <Rail
            id="home-new-episodes"
            title="New episodes"
            note={String(newCount() ?? newRows().length)}
            items={newRows()}
            keyOf={(row) => row.id}
            itemWidth={cardWidth(width(), true)}
            more={() => openSection("Podcasts", "New episodes")}
            cell={(row) => (
              <Card
                id={"home-episode-" + row.id}
                title={row.title}
                subtitle={row.podcast.title}
                shape="square"
                src={row.podcast.image_url ?? ""}
                press={() => open(row.podcast)}
              />
            )}
          />
        )
        : null}
    </View>
  );
}
