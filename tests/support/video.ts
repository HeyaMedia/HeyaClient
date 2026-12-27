// The answer of POST /v1/play for a film that the browser plays as it is.
import type { ServerItem } from "../../api/library";
import type { PlayResponse } from "../../api/play";

export function videoAnswer(item: ServerItem, duration_ms = 6_000_000): PlayResponse {
  const file_id = item.id + "-file";
  return {
    item,
    file_id,
    playback: {
      id: item.id + "-session",
      url: "/v1/files/" + file_id + "/content?ticket=" + "a".repeat(64),
      subtitle_url: null,
      markers: [],
      expires_in_seconds: 14_400,
      plan: {
        action: "direct",
        container: "mp4",
        duration_ms,
        video_codec: "h264",
        audio_codec: "aac",
        channels: 2,
        copy_audio: true,
        height: 1080,
        kbps: 5000,
        tone_map: false,
        deinterlace: false,
        reasons: [],
        workload: "direct",
      },
    },
    position_ms: 0,
    duration_ms,
    part_index: 0,
    part_position_ms: 0,
    parts: [{ index: 0, file_id, start_ms: 0, duration_ms }],
    versions: [{ file_id, part_index: 0, selected: true, height: 1080 }],
    audio_tracks: [],
    subtitle_tracks: [],
    languages: { audio: [], subtitles: [] },
    summary: { video: "1080p · H.264", audio: "AAC · Stereo" },
    up_next: { action: "none", autoplay: false },
  };
}
