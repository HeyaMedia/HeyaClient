import { signal, View } from "nsh";
import { t } from "../../i18n";
import { Actions, Card } from "../../components/Cards";
import { TrackDetails } from "../../components/TrackDetails";
import { SongEntries } from "../../components/Tracks";
import type { Playable } from "../../library";

/** A song as a square card with the menu of a song. */
export function SongCard(p: { song: Playable; play: () => void }) {
  const details = signal(false);
  return (
    <View>
      <Actions
        trigger={
          <Card
            id={"song-" + p.song.id}
            shape="square"
            label={t("Play {title}", { title: p.song.title })}
            title={p.song.title}
            subtitle={p.song.subtitle}
            src={p.song.image}
            press={p.play}
          />
        }
      >
        <SongEntries item={p.song} press={p.play} details={() => details.set(true)} />
      </Actions>
      {details() ? <TrackDetails item={p.song} close={() => details.set(false)} /> : null}
    </View>
  );
}
