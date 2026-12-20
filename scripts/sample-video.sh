#!/bin/sh
# Make the example video for native playback: fixtures/media/heya-sample.mkv.
#
# The file has 60 seconds of a 1080p test pattern with a large timestamp,
# HEVC Main 10 video, English AAC stereo and Danish AC3 5.1 audio, English
# and Danish SRT subtitles, and three chapters. Git ignores fixtures/media/.
#
# Usage: scripts/sample-video.sh [--force]
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/fixtures/media/heya-sample.mkv"
seconds=60

if [ -f "$out" ] && [ "${1:-}" != "--force" ]; then
    echo "$out exists. Use --force to make it again."
    exit 0
fi
if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "Install FFmpeg with libx265 (brew install ffmpeg)." >&2
    exit 1
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/heya-sample.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir -p "$(dirname "$out")"

# One cue every five seconds, so a track change shows within a few seconds.
cues() {
    language=$1
    text=$2
    i=0
    while [ $i -lt $((seconds / 5)) ]; do
        from=$((i * 5))
        printf '%d\n00:00:%02d,000 --> 00:00:%02d,500\n%s %d\n\n' \
            $((i + 1)) "$from" $((from + 4)) "$text" "$from"
        i=$((i + 1))
    done >"$work/$language.srt"
}
cues en "English subtitle at second"
cues da "Dansk undertekst ved sekund"

cat >"$work/chapters.txt" <<'EOF'
;FFMETADATA1
title=Heya sample
[CHAPTER]
TIMEBASE=1/1000
START=0
END=20000
title=Opening
[CHAPTER]
TIMEBASE=1/1000
START=20000
END=40000
title=Middle
[CHAPTER]
TIMEBASE=1/1000
START=40000
END=60000
title=Ending
EOF

# The pattern's own timestamp (top left) is enlarged and placed at the top.
video="[0:v]split[pattern][clock];[clock]crop=102:36:1:1,scale=iw*6:ih*6:flags=neighbor[big];[pattern][big]overlay=x=(W-w)/2:y=72,format=yuv420p10le[v]"
english="[1:a]volume=0.25,aformat=sample_rates=48000:channel_layouts=stereo[en]"
danish="[2:a]volume=0.25,pan=5.1|FL=c0|FR=c0|FC=c0|LFE=0.5*c0|BL=c0|BR=c0[da]"

ffmpeg -hide_banner -loglevel error -y \
    -f lavfi -i "testsrc2=size=1920x1080:rate=24:duration=$seconds" \
    -f lavfi -i "sine=frequency=440:beep_factor=4:sample_rate=48000:duration=$seconds" \
    -f lavfi -i "sine=frequency=330:beep_factor=2:sample_rate=48000:duration=$seconds" \
    -i "$work/en.srt" \
    -i "$work/da.srt" \
    -i "$work/chapters.txt" \
    -filter_complex "$video;$english;$danish" \
    -map "[v]" -map "[en]" -map "[da]" -map 3:s -map 4:s \
    -map_metadata 5 -map_chapters 5 \
    -c:v libx265 -preset fast -crf 24 -profile:v main10 -pix_fmt yuv420p10le \
    -x265-params log-level=error \
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
    -c:a:0 aac -b:a:0 160k \
    -c:a:1 ac3 -b:a:1 384k \
    -c:s srt \
    -metadata:s:a:0 language=eng -metadata:s:a:0 title="English" \
    -metadata:s:a:1 language=dan -metadata:s:a:1 title="Danish 5.1" \
    -metadata:s:s:0 language=eng -metadata:s:s:0 title="English" \
    -metadata:s:s:1 language=dan -metadata:s:s:1 title="Danish" \
    -disposition:a:0 default -disposition:a:1 0 \
    -disposition:s:0 0 -disposition:s:1 0 \
    -t "$seconds" \
    "$work/heya-sample.mkv"

mv "$work/heya-sample.mkv" "$out"
echo "Wrote $out"
