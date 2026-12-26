// Opens the metadata review for one item from the "…" menu of its page. Only an
// administrator sees the entry. The server checks the role again.
import { type Signal, untracked } from "nsh";
import { t } from "../../i18n";
import { notify } from "../../components/Toast";
import { describe } from "../../api/client";
import { refreshItem } from "../../api/admin";
import * as review from "../../api/libraryReview";
import { ReviewEditor } from "./Metadata";

export async function refreshMetadata(p: { id: string; title: string }) {
  try {
    await refreshItem(p.id);
    notify(
      t("Reading the metadata of {title} again. Changes show in a moment.", { title: p.title }),
    );
  } catch (error) {
    notify(describe(error), { tone: "poor" });
  }
}
/** The review entry of one item. Says so when there is none. */
export async function findMatch(p: { id: string; library: string; title: string }) {
  try {
    const page = await review.review(p.library, "all", 0, p.id);
    const item = page?.rows.find((entry) => entry.id === p.id);
    if (!item) {
      notify(t("The server has no metadata record for “{title}” yet.", { title: p.title }));
    }
    return item;
  } catch (error) {
    notify(describe(error));
  }
}
/** The review of an item, and of the parents opened from it. */
export function MatchDialogs(p: { library: string; open: Signal<review.ReviewRow[]> }) {
  return (
    <Each of={p.open().slice(-1)} key={(item) => item.id}>
      {(item) => (
        <ReviewEditor
          library={p.library}
          item={item()}
          openParent={(parent) => p.open.set([...untracked(p.open), parent])}
          close={() => p.open.set(untracked(p.open).slice(0, -1))}
          reload={() => p.open.set([])}
          done={(text) => {
            p.open.set([]);
            notify(text);
          }}
        />
      )}
    </Each>
  );
}
