// The "…" menu of a page, with what an administrator can do to its item. The
// dialogs sit beside the menu, because a menu drops its content when it closes.
import { type JSX, signal, View } from "nsh";
import { adminActivityStatus } from "../../api/events";
import type * as review from "../../api/libraryReview";
import { Action, Divider, MoreActions } from "../../components/Cards";
import { EditItem } from "./EditItem";
import { findMatch, MatchDialogs, refreshMetadata } from "./FixMatch";

export function ItemMenu(p: {
  id: string;
  /** Missing in the sample catalog, which has nothing to edit. */
  library?: string;
  kind: string;
  title: string;
  /** The actions for everyone. */
  children?: JSX.Element;
}) {
  const editing = signal(false);
  const match = signal<review.ReviewRow[]>([]);
  const admin = () => !!p.library && adminActivityStatus() !== "idle";
  return (
    <View>
      {admin() || p.children
        ? (
          <MoreActions id={p.kind + "-more"} label={"More actions for " + p.title}>
            {p.children}
            {admin()
              ? (
                <>
                  {p.children ? <Divider /> : null}
                  <Action
                    icon="edit"
                    label="Edit details and artwork"
                    run={() => editing.set(true)}
                  />
                  <Action
                    icon="settings"
                    label="Fix match"
                    run={() =>
                      void findMatch({ id: p.id, library: p.library!, title: p.title })
                        .then((item) => item && match.set([item]))}
                  />
                  <Action
                    icon="restart"
                    label="Refresh metadata"
                    run={() => void refreshMetadata(p)}
                  />
                </>
              )
              : null}
          </MoreActions>
        )
        : null}
      {editing()
        ? <EditItem id={p.id} title={p.title} kind={p.kind} close={() => editing.set(false)} />
        : null}
      {p.library ? <MatchDialogs library={p.library} open={match} /> : null}
    </View>
  );
}
