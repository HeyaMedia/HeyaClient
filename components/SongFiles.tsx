// The copies of a song, to pick the one that plays. Hidden when there is only one.
import { signal, Text, untracked, View } from "nsh";
import { describe } from "../api/client";
import { live } from "../api/live";
import { chooseTrackFile, type TrackFile, trackFiles } from "../api/music";
import { time } from "../library";
import { ink, radius, row, type } from "../theme";
import { Tap } from "./Controls";
import { Icon } from "./Icon";
import { notify } from "./Toast";

const size = (bytes: number) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0) + " MB";

export function SongFiles(p: { id: string }) {
  const id = untracked(() => p.id);
  const state = live(() => trackFiles(id));
  const busy = signal(false);
  const files = () => state.data()?.files ?? [];
  const playing = () => state.data()?.chosen_file_id ?? state.data()?.default_file_id;
  // Several libraries can hold the same album.
  const libraries = () => new Set(files().map((f) => f.library_id)).size > 1;
  async function choose(file: string) {
    const now = untracked(state.data);
    if (!now || untracked(busy) || file === untracked(playing)) return;
    busy.set(true);
    try {
      await chooseTrackFile(id, file === now.default_file_id ? null : file);
      await state.refresh();
      notify("This file plays the next time the song starts.");
    } catch (e) {
      notify("Could not choose the file. " + describe(e), { tone: "poor" });
    } finally {
      busy.set(false);
    }
  }
  const about = (f: TrackFile) =>
    [
      f.duration_ms ? time(f.duration_ms / 1000) : "",
      size(f.size_bytes),
      libraries() ? f.library_name : "",
      f.file_id === state.data()?.default_file_id
        ? f.format === files()[0]?.format ? "Best quality" : "Default. The others differ in length"
        : "",
    ].filter(Boolean).join("  ·  ");
  return (
    <>
      {files().length > 1
        ? (
          <View testID="song-files" style={{ gap: 6 }}>
            <Text style={type.mono}>FILE THAT PLAYS</Text>
            <Each of={files()} key={(f) => f.file_id}>
              {(f, i) => (
                <Tap
                  id={"song-file-" + i()}
                  label={(f().format ?? f().extension) + ", " + (f().album_title ?? "")}
                  selected={f().file_id === playing()}
                  press={() => void choose(untracked(f).file_id)}
                  hover={{ backgroundColor: ink.hover }}
                  style={[row, {
                    gap: 12,
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                    borderRadius: radius.button,
                    backgroundColor: f().file_id === playing() ? ink.selected : ink.clear,
                  }]}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={[type.label, { numberOfLines: 1 }]}>
                      {[
                        f().format ?? f().extension.toUpperCase(),
                        [f().album_title, f().year && "(" + f().year + ")"].filter(Boolean).join(
                          " ",
                        ),
                      ].filter(Boolean).join("  ·  ")}
                    </Text>
                    <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                      {about(f())}
                    </Text>
                  </View>
                  {f().file_id === playing()
                    ? <Icon name="check" size={16} color={ink.accent} />
                    : null}
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
    </>
  );
}
