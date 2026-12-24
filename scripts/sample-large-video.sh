#!/bin/sh
# Make the video for LargeVideo.test.tsx: fixtures/media/heya-large.mkv.
#
# Two minutes of a 1440p test pattern in MPEG-4 Part 2, which computers decode
# without hardware, with a key frame every eight seconds. Git ignores
# fixtures/media/.
#
# Usage: scripts/sample-large-video.sh [--force]
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/fixtures/media/heya-large.mkv"

if [ -f "$out" ] && [ "${1:-}" != "--force" ]; then
    echo "$out exists. Use --force to make it again."
    exit 0
fi
if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "Install FFmpeg (brew install ffmpeg)." >&2
    exit 1
fi

mkdir -p "$(dirname "$out")"
trap 'rm -f "$out.part"' EXIT
ffmpeg -hide_banner -loglevel error -y \
    -f lavfi -i "testsrc2=size=2560x1440:rate=10:duration=120" \
    -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=120" \
    -c:v mpeg4 -q:v 8 -g 80 -sc_threshold 1000000000 -bf 0 \
    -c:a aac -b:a 96k -f matroska "$out.part"
mv "$out.part" "$out"
echo "Wrote $out"
