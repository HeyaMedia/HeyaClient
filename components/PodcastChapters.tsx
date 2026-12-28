// The chapters of a podcast episode: marks on the time line and a list to jump.
import { Scroll, signal, Text, View } from "nsh";
import { chapterNow, episodeChapters } from "../api/podcastChapters";
import { plural, t } from "../i18n";
import { BarPopover } from "../player/BarPopover";
import { time } from "../library";
import { length, seek } from "../store";
import { handheld, ink, rounding, row, type } from "../theme";
import { toneScope } from "./ArtTone";
import { Tap } from "./Controls";
import { PanelHead } from "./Panel";

/** Where the chapters begin, over a time line of the same width. */
export function ChapterMarks() {
  return (
    <View
      testID="chapter-marks"
      style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, pointerEvents: "none" }}
    >
      <Each of={episodeChapters().filter((c) => c.start_ms > 0 && c.start_ms < length() * 1000)}>
        {(chapter) => (
          <View
            style={{
              position: "absolute",
              left: `${chapter().start_ms / length() / 10}%`,
              top: 15,
              width: 2,
              height: 10,
              borderRadius: 1,
              backgroundColor: ink.secondary,
            }}
          />
        )}
      </Each>
    </View>
  );
}

const open = signal(false);

function List() {
  const tone = toneScope();
  const rows = () => (
    <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
      <Each of={episodeChapters()}>
        {(chapter, index) => {
          const current = () => index() === chapterNow();
          return (
            <Tap
              id={"chapter-" + index()}
              label={chapter().title + ", " + time(chapter().start_ms / 1000)}
              selected={current()}
              press={() => {
                seek(chapter().start_ms / 1000);
                open.set(false);
              }}
              style={[row, {
                gap: 12,
                minHeight: handheld() ? 48 : 36,
                paddingHorizontal: 10,
                paddingVertical: 6,
                backgroundColor: current() ? tone().selected : ink.clear,
                ...rounding.button,
              }]}
            >
              <Text style={[type.time, { minWidth: 48 }]}>{time(chapter().start_ms / 1000)}</Text>
              <Text
                style={[type.label, {
                  flex: 1,
                  minWidth: 0,
                  color: current() ? tone().accent : ink.text,
                }]}
              >
                {chapter().title}
              </Text>
            </Tap>
          );
        }}
      </Each>
    </View>
  );
  return (
    <View testID="chapters-panel">
      <PanelHead
        title={t("Chapters")}
        line={plural(episodeChapters().length, "{n} chapter", "{n} chapters")}
      />
      {handheld() ? rows() : <Scroll style={{ maxHeight: 420 }}>{rows()}</Scroll>}
    </View>
  );
}

/** The button with the list. Nothing for an episode without chapters. */
export function ChaptersButton() {
  return (
    <>
      {episodeChapters().length > 0
        ? (
          <BarPopover
            id="chapters"
            label={t("Chapters")}
            icon="libraryList"
            on={false}
            open={open}
            width={380}
          >
            <List />
          </BarPopover>
        )
        : null}
    </>
  );
}
