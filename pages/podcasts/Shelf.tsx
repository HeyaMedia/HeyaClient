// A sidebar page of episodes from the followed shows, such as New episodes.
import { type JSX, Text, View } from "nsh";
import { Empty } from "../../components/Controls";
import { Page } from "../../components/Layout";
import type { Playable } from "../../library";
import { compact, ink, inset, type } from "../../theme";

export function EpisodeShelf(p: {
  title: string;
  note: string;
  items: () => Playable[];
  loaded: boolean;
  /** Stands under the heading, such as a failed load. */
  status: JSX.Element;
  emptyTitle: string;
  emptyText: string;
  emptyAction: string;
  emptyPress: () => void;
  row: (item: () => Playable) => JSX.Element;
}) {
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 18, gap: 6 }}>
        <Text style={[type.mono, { color: ink.accent }]}>PODCASTS</Text>
        <Text role="header" style={compact() ? type.page : type.display}>{p.title}</Text>
        <Text style={type.mono}>{p.note}</Text>
      </View>
      {p.status}
      <View style={{ paddingHorizontal: inset() }}>
        {p.items().length
          ? (
            <View>
              <Each of={p.items()} key={(i) => i.id}>{p.row}</Each>
            </View>
          )
          : p.loaded
          ? (
            <Empty
              title={p.emptyTitle}
              text={p.emptyText}
              action={p.emptyAction}
              press={p.emptyPress}
            />
          )
          : null}
      </View>
    </Page>
  );
}
