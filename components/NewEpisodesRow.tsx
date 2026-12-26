// Home's row of the episodes that arrived in followed shows. A card opens its show.
import { computed, View } from "nsh";
import { t } from "../i18n";
import { newCount, newRows, openShow } from "../api/newEpisodes";
import { openSection } from "../store";
import { cardWidth, roomWidth } from "../theme";
import { Card } from "./Cards";
import { Rail } from "./Layout";

export function NewEpisodesRow() {
  const any = computed(() => newRows().length > 0);
  return (
    <View>
      {any()
        ? (
          <Rail
            id="home-new-episodes"
            title={t("New episodes")}
            note={String(newCount() ?? newRows().length)}
            items={newRows()}
            keyOf={(row) => row.id}
            itemWidth={cardWidth(roomWidth(), true)}
            more={() => openSection("Podcasts", "New episodes")}
            cell={(row) => (
              <Card
                id={"home-episode-" + row.id}
                title={row.title}
                subtitle={row.podcast.title}
                shape="square"
                icon="podcast"
                src={row.podcast.image_url ?? ""}
                press={() => openShow(row.podcast)}
              />
            )}
          />
        )
        : null}
    </View>
  );
}
