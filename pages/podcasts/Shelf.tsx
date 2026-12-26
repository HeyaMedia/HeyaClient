// A list of episodes from every followed show: the new ones, or those in progress.
import { type JSX, Text, View } from "nsh";
import { capitals, t } from "../../i18n";
import { Button, Empty } from "../../components/Controls";
import { Page } from "../../components/Layout";
import { Retry } from "../../components/Retry";
import { listenProblem } from "../../api/radio";
import type { ApiError } from "../../api/client";
import type { Playable } from "../../library";
import { compact, ink, inset, type } from "../../theme";
import { Notice } from "../admin/parts";

export function EpisodeShelf(p: {
  title: string;
  note: string;
  items: () => Playable[];
  loaded: boolean;
  loading: boolean;
  error: ApiError | undefined;
  retry: () => void;
  /** Reads the next page, while there is one. */
  more: (() => void) | undefined;
  /** Stands under the heading, such as a failed load of the shows. */
  status: JSX.Element;
  search: JSX.Element;
  searching: boolean;
  clear: () => void;
  emptyTitle: string;
  emptyText: string;
  emptyAction: string;
  emptyPress: () => void;
  row: (item: () => Playable) => JSX.Element;
}) {
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 18, gap: 6 }}>
        <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Podcasts"))}</Text>
        <Text role="header" style={compact() ? type.page : type.display}>{p.title}</Text>
        <Text style={type.mono}>{p.note}</Text>
      </View>
      {p.status}
      <View style={{ paddingHorizontal: inset(), gap: 6 }}>
        <View>{p.items().length || p.searching ? p.search : null}</View>
        {p.error
          ? (
            <Notice
              id="shelf-error"
              tone="fair"
              text={t("Could not load the episodes. {error}", { error: listenProblem(p.error) })}
              action={
                <Retry small id="shelf-retry" icon="restart" label={t("Retry")} press={p.retry} />
              }
            />
          )
          : null}
        {p.items().length
          ? (
            <View>
              <Each of={p.items()} key={(i) => i.id}>{p.row}</Each>
            </View>
          )
          : p.loading
          ? (
            <Text
              accessibilityState={{ busy: true }}
              style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
            >
              {capitals(t("Loading episodes…"))}
            </Text>
          )
          : p.loaded && p.searching
          ? (
            <View style={{ paddingVertical: 20, gap: 12, alignItems: "flex-start" }}>
              <Text style={type.body}>{t("No episodes match your search.")}</Text>
              <Button small label={t("Clear search")} press={p.clear} />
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
        <View style={{ alignItems: "center", paddingTop: 12 }}>
          {p.more
            ? (
              <Button
                id="shelf-more"
                label={p.loading ? t("Loading…") : t("Show more")}
                disabled={p.loading}
                press={() => p.more?.()}
              />
            )
            : null}
        </View>
      </View>
    </Page>
  );
}
