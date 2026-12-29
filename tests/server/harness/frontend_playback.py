"""Synthetic videos for the playback intent contract."""
from pathlib import Path
import struct
import subprocess
import tempfile


DURATION = 30
CREDITS_MS = 25_000
PILOT_DURATION = 34
PILOT_INTRO_MS = (2_000, 8_000)
PILOT_CREDITS_MS = 29_000


def write_bitmap_subtitle(path):
    # The PGS packet structure matches the synthetic cue in backend/tests/playback.py.
    # FFmpeg can copy these bitmap packets into Matroska alongside the text track.
    def packet(at, kind, payload=b""):
        return struct.pack(">2sIIBH", b"PG", at, at, kind, len(payload)) + payload

    def composition(number, state, objects):
        return struct.pack(">HHBHBBB", 640, 360, 0x10, number, state, 0, 0) + objects

    on, off = 315_000, 675_000
    window = struct.pack(">BBHHHH", 1, 0, 240, 280, 160, 30)
    objects = struct.pack(">BHBBHH", 1, 1, 0, 0, 240, 280)
    palette = bytes([0, 0, 1, 235, 128, 128, 255])
    raster = bytes([0, 0xC0, 160, 1, 0, 0]) * 30
    image = struct.pack(">HBB", 1, 0, 0xC0) + (len(raster) + 4).to_bytes(3, "big")
    image += struct.pack(">HH", 160, 30) + raster
    path.write_bytes(b"".join([
        packet(on, 0x16, composition(0, 0x80, objects)), packet(on, 0x17, window),
        packet(on, 0x14, palette), packet(on, 0x15, image), packet(on, 0x80),
        packet(off, 0x16, composition(1, 0, b"\x00")), packet(off, 0x80),
    ]))


def write_video(path, color, frequency, *, size="640x360", hdr=False, duration=DURATION, audio_codec="aac",
                inputs=(), output=()):
    encoding = ["-pix_fmt", "yuv420p"]
    if hdr:
        encoding = ["-pix_fmt", "yuv420p10le", "-x264-params",
                    "colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc", "-movflags", "+write_colr"]
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", f"color=c={color}:s={size}:r=24:d={duration}",
        "-f", "lavfi", "-i", f"sine=frequency={frequency}:sample_rate=48000:duration={duration}", *inputs,
        "-map", "0:v:0", "-map", "1:a:0", "-t", str(duration),
        "-c:v", "libx264", "-threads:v", "2", "-preset", "ultrafast", "-crf", "28", "-g", "48", *encoding,
        "-c:a", audio_codec, "-ac", "2", "-b:a", "48k", *output, path,
    ], check=True, timeout=60)


def write_chapters(path, entries):
    path.write_text(";FFMETADATA1\n" + "".join(
        f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={start}\nEND={end}\ntitle={title}\n"
        for start, end, title in entries
    ))


def seed_playback_media(library):
    twin = library / "movies/Twin Reel (2019)"
    twin.mkdir()
    write_video(twin / "Twin Reel (2019) - cd1.mp4", "navy", 440)
    write_video(twin / "Twin Reel (2019) - cd2.mp4", "maroon", 554)

    horizon = library / "movies/Glass Horizon (2022)"
    horizon.mkdir()
    # Mark both encodes as versions of the same part.
    write_video(horizon / "Glass Horizon (2022) - 720p - part1.mp4", "darkcyan", 392, size="1280x720")
    write_video(horizon / "Glass Horizon (2022) - 1080p HDR - part1.mp4", "darkcyan", 392, size="1920x1080", hdr=True)

    lantern = library / "movies/Lantern Harbor (2020).mp4"
    write_video(lantern, "midnightblue", 440, duration=12)
    lantern.with_suffix(".en.srt").write_text(
        "1\n00:00:02,000 --> 00:00:06,000\nThe lantern is lit.\n", encoding="utf-8",
    )

    voices = library / "movies/Two Voices (2020)"
    voices.mkdir()
    season = library / "tv/Harbor Signal (2024)/Season 01"
    season.mkdir(parents=True)
    with tempfile.TemporaryDirectory(prefix="heya-media-inputs-", dir=library.parent) as temp:
        temp = Path(temp)
        subtitle = temp / "english.srt"
        subtitle.write_text("1\n00:00:02,000 --> 00:00:06,000\nThe ferry is ready.\n", encoding="utf-8")
        bitmap = temp / "danish.sup"
        write_bitmap_subtitle(bitmap)
        voices_mkv = voices / "Two Voices (2020).mkv"
        write_video(
            voices_mkv, "darkgreen", 440,
            inputs=("-f", "lavfi", "-i", f"sine=frequency=660:sample_rate=48000:duration={DURATION}",
                    "-i", subtitle, "-itsoffset", "3.5", "-f", "sup", "-i", bitmap),
            output=("-map", "2:a:0", "-map", "3:s:0", "-map", "4:s:0", "-c:s", "copy",
                    "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=dan",
                    "-metadata:s:s:0", "language=eng", "-metadata:s:s:1", "language=dan",
                    "-disposition:a:0", "default", "-disposition:a:1", "0",
                    "-disposition:s:0", "forced", "-disposition:s:1", "0"),
        )
        # Reuse the H.264 and both AAC streams. MP4 carries only the text subtitle.
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-i", voices_mkv,
            "-map", "0:v:0", "-map", "0:a:0", "-map", "0:a:1", "-map", "0:s:0",
            "-c", "copy", "-c:s", "mov_text", "-disposition:s:0", "forced", "-movflags", "+faststart",
            library / "movies/Two Voices Web (2020).mp4",
        ], check=True, timeout=30)
        chapters = temp / "chapters.ffmetadata"
        write_chapters(chapters, [(0, CREDITS_MS, "Feature"), (CREDITS_MS, DURATION * 1000, "Credits")])
        for number, (color, frequency) in enumerate((("navy", 330), ("darkgreen", 392), ("maroon", 494)), 1):
            write_video(season / f"Harbor Signal (2024) - S01E{number:02d}.mp4", color, frequency,
                        inputs=("-f", "ffmetadata", "-i", chapters), output=("-map_chapters", "2"))
        intro_start, intro_end = PILOT_INTRO_MS
        write_chapters(chapters, [(0, intro_start, "Prelude"), (intro_start, intro_end, "Intro"),
                                  (intro_end, PILOT_CREDITS_MS, "Feature"), (PILOT_CREDITS_MS, PILOT_DURATION * 1000, "Credits")])
        # A pilot can offer the first episode in Up Next and leaves episode 3 as the finale.
        write_video(season / "Harbor Signal (2024) - S01E00.mkv", "darkslateblue", 370,
                    duration=PILOT_DURATION, audio_codec="ac3", inputs=("-f", "ffmetadata", "-i", chapters),
                    output=("-map_chapters", "2"))


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def verify_play_intent(items, request):
    def detail(key, count, duration=DURATION):
        result = request(f"/v1/items/{items[key]}")
        require(result["status"] == 200, f"Reading {key} returned HTTP {result['status']}")
        record = result["data"]
        sources = record["sources"]
        require(len(sources) == count and all(row["available"] for row in sources),
                f"Expected {count} available sources for {key}")
        require(all(abs(float(row["probe"]["format"]["duration"]) - duration) <= 1 for row in sources),
                f"Expected each source for {key} to run for about {duration} seconds")
        return record

    twin = detail("twin-reel", 2)["sources"]
    require([row["position"] for row in twin] == [1, 2], "Twin Reel did not scan as two ordered parts")
    versions = detail("glass-horizon", 2)["sources"]
    require(all(row["position"] == 1 for row in versions), "Glass Horizon did not scan as two versions of one part")
    clips = {next(stream["height"] for stream in row["probe"]["streams"] if stream["codec_type"] == "video"): row
             for row in versions}
    require(set(clips) == {720, 1080}, "Glass Horizon sources did not report 720p and 1080p")
    hdr = clips[1080]
    require(any(stream.get("color_transfer") == "smpte2084" for stream in hdr["probe"]["streams"]),
            "The 1080p version of Glass Horizon is missing its PQ transfer tag")

    streams = detail("two-voices", 1)["sources"][0]["probe"]["streams"]
    audio = [stream for stream in streams if stream["codec_type"] == "audio"]
    subtitles = [stream for stream in streams if stream["codec_type"] == "subtitle"]
    require([stream["tags"]["language"] for stream in audio] == ["eng", "dan"], "Unexpected Two Voices audio languages")
    require([(stream["tags"]["language"], stream["codec_name"], stream["disposition"]["forced"]) for stream in subtitles]
            == [("eng", "subrip", 1), ("dan", "hdmv_pgs_subtitle", 0)], "Unexpected Two Voices subtitles")
    credits = dict(kind="credits", start_ms=CREDITS_MS, end_ms=DURATION * 1000, origin="chapter")
    for number in range(1, 4):
        episode = detail(f"harbor-signal-s1e{number}", 1)
        require(episode["item"]["parent_id"] == items["harbor-signal-s1"] and episode["item"]["number"] == number,
                f"Harbor Signal episode {number} did not scan into season 1")
        require(credits in episode["sources"][0]["markers"], f"Episode {number} did not report its credits chapter")
    pilot = detail("harbor-signal-s1e0", 1, duration=PILOT_DURATION)
    require(pilot["item"]["parent_id"] == items["harbor-signal-s1"] and pilot["item"]["number"] == 0,
            "Harbor Signal's pilot did not scan as season 1 episode 0")
    intro_start, intro_end = PILOT_INTRO_MS
    pilot_markers = [dict(kind="intro", start_ms=intro_start, end_ms=intro_end, origin="chapter"),
                     dict(kind="credits", start_ms=PILOT_CREDITS_MS, end_ms=PILOT_DURATION * 1000, origin="chapter")]
    require(pilot["sources"][0]["markers"] == pilot_markers, "The item API did not report the pilot's intro and credits")
    print("Scanned parts, versions, tracks and chapter markers verified through the item API", flush=True)

    sessions = []

    def play(key, intent="start", **options):
        profile = {"preset": "native", "hdr": True, "hls": True}
        result = request("/v1/play", "POST", {"item": items[key], "intent": intent, "profile": profile, **options})
        require(result["status"] == 201,
                f"POST /v1/play for {key} returned HTTP {result['status']}; expected HTTP 201 from this Heya executable")
        response = result["data"]
        sessions.append(response["playback"]["id"])
        return response

    try:
        web = play("two-voices-mp4", profile={"preset": "portable", "hls": False})
        require(web["playback"]["plan"]["action"] == "direct", "Two Voices Web did not play directly with the portable profile")
        require([(row["id"], row["language"], row["codec"]) for row in web["audio_tracks"]]
                == [(1, "eng", "aac"), (2, "dan", "aac")], "Unexpected Two Voices Web audio tracks")
        require([(row["id"], row["language"], row["codec"], row["forced"]) for row in web["subtitle_tracks"]]
                == [(3, "eng", "mov_text", True)], "Unexpected Two Voices Web subtitle track")
        print("Portable Two Voices MP4 returned HTTP 201 with both AAC tracks and its forced mov_text subtitle", flush=True)

        movie = play("twin-reel")
        parts = movie["parts"]
        require([(row["index"], row["file_id"]) for row in parts] == [(i, row["id"]) for i, row in enumerate(twin)],
                "Play intent returned unexpected Twin Reel parts")
        require(movie["part_index"] == 0 and parts[0]["start_ms"] == 0 and parts[1]["start_ms"] == parts[0]["duration_ms"]
                and movie["duration_ms"] == parts[1]["start_ms"] + parts[1]["duration_ms"],
                "Play intent returned unexpected Twin Reel timing")
        require(movie["up_next"]["action"] == "next_part", "Play intent did not offer the second Twin Reel part")

        movie = play("glass-horizon", file_id=hdr["id"])
        require(len(movie["parts"]) == 1 and movie["file_id"] == hdr["id"], "Play intent did not keep the selected HDR version")
        require({(row["height"], row["selected"], row["part_index"]) for row in movie["versions"]}
                == {(720, False, 0), (1080, True, 0)}, "Play intent returned unexpected Glass Horizon versions")
        require(any(row["selected"] and row["hdr"] for row in movie["versions"]), "Play intent lost the selected HDR flag")

        movie = play("two-voices", audio_track=audio[1]["index"], subtitle_track=subtitles[0]["index"])
        require({(row["id"], row["selected"]) for row in movie["audio_tracks"]}
                == {(audio[0]["index"], False), (audio[1]["index"], True)}, "Play intent did not select the Danish audio")
        require({(row["id"], row["codec"], row["forced"], row["selected"]) for row in movie["subtitle_tracks"]}
                == {(subtitles[0]["index"], "subrip", True, True), (subtitles[1]["index"], "hdmv_pgs_subtitle", False, False)},
                "Play intent did not report both the forced text and bitmap subtitles")

        episode = play("harbor-signal-s1e1", "episode", context={"kind": "series", "id": items["harbor-signal"]})
        require(credits in episode["playback"]["markers"], "Play intent lost the credits chapter")
        up_next = episode["up_next"]
        require(up_next["action"] == "next_episode" and up_next["show_at_ms"] == CREDITS_MS
                and up_next["item"]["id"] == items["harbor-signal-s1e2"], "Play intent did not offer episode 2 at closing credits")

        pilot = play("harbor-signal-s1e0", "episode", context={"kind": "series", "id": items["harbor-signal"]},
                     profile={"preset": "portable", "hls": False, "fragmented_mp4": True})
        plan = pilot["playback"]["plan"]
        require(plan["action"] != "direct" and plan["output"]["container"] == "fmp4",
                "Harbor Signal's pilot did not get a converted fragmented MP4")
        require(pilot["playback"]["markers"] == pilot_markers, "Fragmented MP4 lost the pilot's intro or credits markers")
        up_next = pilot["up_next"]
        require(up_next["action"] == "next_episode" and up_next["show_at_ms"] == PILOT_CREDITS_MS
                and up_next["item"]["id"] == items["harbor-signal-s1e1"], "Play intent did not offer First Watch at the pilot's credits")
        print(f"Harbor Signal pilot returned a {plan['action']} fragmented MP4 with intro, credits and Up Next", flush=True)
    finally:
        for session in sessions:
            request(f"/v1/playback/{session}", "DELETE")
    print("Play intent returned the expected parts, versions, tracks, markers and up-next items", flush=True)
