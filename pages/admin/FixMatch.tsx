// Opens the metadata review for one item from its own page. Only an
// administrator sees the button. The server checks the role again.
import { signal, Text, untracked } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Circle, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { notify } from "../../components/Toast";
import { describe } from "../../api/client";
import { adminActivityStatus } from "../../api/events";
import { refreshItem } from "../../api/admin";
import * as review from "../../api/libraryReview";
import { ReviewEditor } from "./Metadata";

/** Reads the metadata of an item again, now. */
export function RefreshButton(p: { id: string; title: string }) {
  const busy = signal(false);
  async function run() {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      await refreshItem(p.id);
      notify("Reading the metadata of " + p.title + " again. Changes show in a moment.");
    } catch (error) {
      notify(describe(error), { tone: "poor" });
    } finally {
      busy.set(false);
    }
  }
  return (
    <>
      {adminActivityStatus() === "idle" ? null : (
        <Circle
          filled
          id="refresh-metadata"
          icon="restart"
          label="Refresh metadata"
          disabled={busy()}
          press={() => void run()}
        />
      )}
    </>
  );
}

export function FixMatchButton(p: {
  id: string;
  library: string;
  title: string;
  /** A round icon, for a row of icons. */
  round?: boolean;
}) {
  const open = signal<review.ReviewRow[]>([]);
  const busy = signal(false);
  async function load() {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      const page = await review.review(p.library, "all", 0, p.id);
      const item = page?.rows.find((entry) => entry.id === p.id);
      if (item) open.set([item]);
      else notify("The server has no metadata record for “" + p.title + "” yet.");
    } catch (error) {
      notify(describe(error));
    } finally {
      busy.set(false);
    }
  }
  return (
    <>
      {adminActivityStatus() === "idle" ? null : p.round
        ? (
          <Circle
            filled
            id="fix-match"
            icon="settings"
            label={"Fix the match of " + p.title}
            press={() => void load()}
          />
        )
        : (
          <Tap
            id="fix-match"
            label={"Fix the match or metadata of " + p.title}
            disabled={busy()}
            press={() => void load()}
            style={[
              row,
              { justifyContent: "center" },
              {
                gap: 8,
                minHeight: 40,
                paddingHorizontal: 14,
                borderRadius: radius.button,
                backgroundColor: ink.glass,
                opacity: busy() ? 0.6 : 1,
              },
            ]}
          >
            <Icon name="settings" size={16} color={ink.text} />
            <Text style={[type.label, { fontSize: 13.5, color: ink.text }]}>Fix match</Text>
          </Tap>
        )}
      <Each of={open().slice(-1)} key={(item) => item.id}>
        {(item) => (
          <ReviewEditor
            library={p.library}
            item={item()}
            openParent={(parent) => open.set([...untracked(open), parent])}
            close={() => open.set(untracked(open).slice(0, -1))}
            reload={() => open.set([])}
            done={(text) => {
              open.set([]);
              notify(text);
            }}
          />
        )}
      </Each>
    </>
  );
}
