// The "…" menu of a page: its less common actions, and what an administrator can
// do to its item. The dialogs sit beside the menu, because a menu drops its content when it closes.
import { computed, type JSX, signal, View } from "nsh";
import { t } from "../../i18n";
import type * as review from "../../api/libraryReview";
import { mayEdit, rights } from "../../api/rights";
import { Action, Divider, MoreActions } from "../../components/Cards";
import { ShareActions } from "../../components/Share";
import { Subtitles } from "../Subtitles";
import { EditorWindow } from "./editor/Window";
import { findMatch, MatchDialogs, refreshMetadata } from "./FixMatch";

export function ItemMenu(p: {
  id: string;
  /** Missing in the sample catalog, which has nothing to edit. */
  library?: string;
  kind: string;
  title: string;
  /** A season or an episode follows its series, so it has no match of its own. */
  matched?: boolean;
  /** Offer the subtitles of a movie or an episode, for this file. */
  subtitles?: { file?: string };
  /** The actions for everyone. */
  children?: JSX.Element;
}) {
  const editing = signal(false);
  const captions = signal(false);
  // Stable values, so that an entry that arrives later does not rebuild the open menu.
  const everyone = computed(() => !!p.children || !!p.subtitles || !!p.library);
  const captioned = computed(() => !!p.subtitles);
  const match = signal<review.ReviewRow[]>([]);
  const admin = computed(() => !!p.library && !!rights()?.admin);
  const edits = computed(() => admin() || (!!p.library && mayEdit()));
  const shown = computed(() => edits() || everyone());
  return (
    <View>
      {shown()
        ? (
          <MoreActions
            filled
            id={p.kind + "-more"}
            label={t("More actions for {title}", { title: p.title })}
          >
            {p.children}
            {captioned()
              ? <Action icon="captions" label={t("Subtitles")} run={() => captions.set(true)} />
              : null}
            {p.library ? <ShareActions quiet id={p.id} /> : null}
            {edits() && everyone() ? <Divider /> : null}
            {edits()
              ? (
                <Action
                  icon="edit"
                  label={t("Edit details and artwork")}
                  run={() => editing.set(true)}
                />
              )
              : null}
            {admin()
              ? (
                <>
                  {p.matched === false ? null : (
                    <Action
                      icon="settings"
                      label={t("Fix match")}
                      run={() =>
                        void findMatch({ id: p.id, library: p.library!, title: p.title })
                          .then((item) => item && match.set([item]))}
                    />
                  )}
                  <Action
                    icon="restart"
                    label={t("Refresh metadata")}
                    run={() => void refreshMetadata(p)}
                  />
                </>
              )
              : null}
          </MoreActions>
        )
        : null}
      {editing()
        ? <EditorWindow id={p.id} title={p.title} close={() => editing.set(false)} />
        : null}
      {captions()
        ? (
          <Subtitles
            id={p.id}
            file={p.subtitles?.file}
            title={p.title}
            close={() => captions.set(false)}
          />
        )
        : null}
      {p.library ? <MatchDialogs library={p.library} open={match} /> : null}
    </View>
  );
}
