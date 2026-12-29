#!/usr/bin/env bash
# Run inside the loopback-only service, after preparing the image and NSH.
set -euo pipefail
export SERVER_IMAGE_ROOT=${1:?expected the prepared release directory}
export HEYA_TEST_SERVER_SOURCE=$SERVER_IMAGE_ROOT
export PYTHONDONTWRITEBYTECODE=1

# The server's generator expects ImageMagick 7 and a macOS font. Use the
# client's synthetic book instead of enabling a PDF delegate on Ubuntu.
magick() {
  if [[ ${!#} == *.pdf ]]; then
    python3 -c 'from pathlib import Path; import sys; from frontend_readers import write_pdf; write_pdf(Path(sys.argv[1]))' "${!#}"
  else
    convert "${@/$FONT/DejaVu-Sans-Bold}"
  fi
}
export -f magick
PYTHONPATH="$PWD/tests/server/harness" bash "$SERVER_IMAGE_ROOT/testdata/media/generate.sh"
python3 tests/server/harness/runner.py --all --jobs 2 --binary "$SERVER_IMAGE_ROOT/heya"
