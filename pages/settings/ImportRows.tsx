// The titles that another service names: which were found here, and a choice for the others.
import { cleanup, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../../i18n";
import {
  type ImportRow,
  type ImportTitle,
  plexReason,
  type RowChoice,
  type RowFilter,
  type RowSource,
} from "../../api/imports";
import { Button } from "../../components/Controls";
import { minutes } from "../../library";
import { ink, row, type } from "../../theme";
import { count } from "../admin/format";
import { Choices, More, Notice } from "../admin/parts";

export interface Counts {
  found: number;
  unsure: number;
  missing: number;
  left_out: number;
}
const length = (ms?: number | null) =>
  ms == null
    ? ""
    : ms >= 3600000
    ? minutes(Math.round(ms / 60000))
    : Math.floor(ms / 60000) + ":" + String(Math.floor(ms / 1000) % 60).padStart(2, "0");
const facts = (
  item: {
    artist: string;
    album: string;
    duration_ms?: number | null;
    year?: number | null;
    episode_number?: number | null;
  },
) =>
  [
    item.artist,
    item.album,
    item.episode_number != null
      ? t("Episode {episodeNumber}", { episodeNumber: item.episode_number })
      : "",
    item.year ? String(item.year) : "",
    length(item.duration_ms),
  ].filter(Boolean)
    .join("  ·  ");
const proofs: Record<string, string> = {
  path: later("Same file"),
  id: later("Same ID"),
  text: later("Same title, artist and length"),
  hand: later("Your choice"),
};
const empty: Record<RowFilter, string> = {
  found: later("Nothing was found here."),
  unsure: later("Nothing needs a choice."),
  missing: later("Nothing is missing."),
  left_out: later("Nothing is left out."),
};

function Title(p: { title: string; about: string }) {
  return (
    <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
      <Text style={[type.label, { numberOfLines: 1 }]}>{p.title}</Text>
      <Text style={[type.meta, { numberOfLines: 1 }]}>{p.about}</Text>
    </View>
  );
}

export function ImportRows(p: {
  source: RowSource;
  counts: Counts;
  /** What the filter is called. */
  name?: string;
  /** A choice was made, so the counts are to be read again. */
  changed: () => void;
}) {
  const source = untracked(() => p.source);
  const start = untracked(() => p.counts);
  const filter = signal<RowFilter>(start.unsure ? "unsure" : start.missing ? "missing" : "found");
  const rows = signal<ImportRow[]>([]);
  const total = signal(0);
  const reading = signal(true);
  const deciding = signal(-1);
  const error = signal("");
  let serial = 0;
  let next = 0;
  cleanup(() => serial++);

  async function read(fresh: boolean) {
    const mine = ++serial;
    reading.set(true);
    error.set("");
    if (fresh) next = 0;
    try {
      const page = await source.read(untracked(filter), next);
      if (mine !== serial) return;
      const known = new Set(fresh ? [] : untracked(rows).map((r) => r.position));
      next += page.items.length;
      rows.set([
        ...(fresh ? [] : untracked(rows)),
        ...page.items.filter((r) => !known.has(r.position)),
      ]);
      // An empty page ends the list, whatever its total says.
      total.set(page.items.length ? page.total : untracked(rows).length);
    } catch (e) {
      if (mine === serial) error.set(plexReason(e));
    } finally {
      if (mine === serial) reading.set(false);
    }
  }
  void read(true);
  const show = (id: string) => {
    if (id === untracked(filter)) return;
    filter.set(id as RowFilter);
    rows.set([]);
    total.set(0);
    void read(true);
  };
  async function choose(position: number, choice: RowChoice) {
    if (untracked(deciding) >= 0) return;
    deciding.set(position);
    error.set("");
    try {
      const now = await source.choose(position, choice);
      // A row that no longer fits stays until the next reading, with its new state and a way back.
      rows.update((all) => all.map((r) => r.position === position ? now : r));
      p.changed();
    } catch (e) {
      error.set(plexReason(e));
    } finally {
      deciding.set(-1);
    }
  }
  const tab = (id: RowFilter, label: string) => ({ id, label: label + "  " + count(p.counts[id]) });
  const back = (r: ImportRow) => (
    <Button
      small
      quiet
      id={"import-back-" + r.position}
      label={t("Undo choice")}
      about={r.title}
      disabled={deciding() >= 0}
      press={() => void choose(r.position, { choice: "automatic" })}
    />
  );
  const candidate = (r: () => ImportRow, c: () => ImportTitle) => (
    <View style={[row, { gap: 12, minHeight: 44, paddingLeft: 16, flexWrap: "wrap" }]}>
      <Title title={c().title} about={facts(c())} />
      <Button
        small
        id={"import-choose-" + r().position + "-" + c().id}
        label={t("Choose")}
        about={c().title + ", " + facts(c())}
        disabled={deciding() >= 0}
        press={() =>
          void choose(r().position, { choice: "entity", entity_id: c().id })}
      />
    </View>
  );
  return (
    <View testID="import-rows" style={{ gap: 12 }}>
      <Choices
        id="import-filter"
        name={p.name ?? t("Songs to show")}
        items={[
          tab("found", t("Found")),
          tab("unsure", t("Unsure")),
          tab("missing", t("Missing")),
          tab("left_out", t("Left out")),
        ]}
        value={filter()}
        choose={show}
      />
      {error()
        ? (
          <Notice
            id="import-rows-error"
            tone="poor"
            text={error()}
            action={<Button small label={t("Retry")} press={() => void read(true)} />}
          />
        )
        : null}
      <View>
        <Each of={rows()} key={(r) => String(r.position)}>
          {(r) => (
            <View
              testID={"import-row-" + r().position}
              style={{ paddingVertical: 8, gap: 6, borderBottomWidth: 1, borderColor: ink.rule }}
            >
              <View style={[row, { gap: 12, minHeight: 40, flexWrap: "wrap" }]}>
                <Title title={r().title} about={facts(r())} />
                {r().state === "found"
                  ? (
                    <Text style={type.meta}>
                      {r().proof === "text" && r().kind !== "track"
                        ? t("Same title")
                        : said(proofs[r().proof ?? ""]) ?? t("Found")}
                    </Text>
                  )
                  : r().state === "missing"
                  ? <Text style={type.meta}>{t("Not in your libraries")}</Text>
                  : null}
                {r().state === "unsure"
                  ? (
                    <Button
                      small
                      quiet
                      id={"import-leave-" + r().position}
                      label={t("Leave out")}
                      about={r().title}
                      disabled={deciding() >= 0}
                      press={() => void choose(r().position, { choice: "left_out" })}
                    />
                  )
                  : null}
                {r().state === "left_out" || r().proof === "hand" ? back(r()) : null}
              </View>
              {r().state === "unsure"
                ? <Each of={r().candidates} key={(c) => c.id}>{(c) => candidate(r, c)}</Each>
                : null}
            </View>
          )}
        </Each>
      </View>
      {rows().length
        ? (
          <More
            id="import-more"
            more={rows().length < total()}
            busy={reading()}
            press={() => void read(false)}
          />
        )
        : error()
        ? null
        : (
          <Text style={type.meta}>
            {reading()
              ? t("Loading…")
              : p.counts[filter()]
              ? t("Your account sees the number only, not the names.")
              : said(empty[filter()])}
          </Text>
        )}
    </View>
  );
}
