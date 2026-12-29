#!/usr/bin/env bash
# Prepare a disposable directory on the Linux runner. Keep the image's loader
# and libraries together, even when the runner uses an older glibc.
set -euo pipefail
work=${1:?expected a new directory}
mkdir -m 700 "$work"
version=$(curl -fsSL --retry 3 https://api.github.com/repos/HeyaMedia/HeyaServer/releases/latest | jq -er .tag_name)
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Unexpected server release tag' >&2; exit 1; }
image=ghcr.io/heyamedia/heya-server:$version
docker pull "$image"
id=$(docker create "$image")
trap 'docker rm -v "$id" >/dev/null' EXIT
docker cp "$id:/usr/local/bin/heya" "$work/server"
docker cp "$id:/usr/local/lib" "$work/local"
docker cp "$id:/usr/lib/x86_64-linux-gnu" "$work/lib"
# The harness copies the executable to a temporary path before starting it.
cat > "$work/heya" <<'EOF'
#!/bin/sh
root=${SERVER_IMAGE_ROOT:?}
exec "$root/lib/ld-linux-x86-64.so.2" --library-path "$root/local:$root/lib" "$root/server" "$@"
EOF
chmod 700 "$work/heya"
SERVER_IMAGE_ROOT="$work" "$work/heya" --help >/dev/null

# Only take the migration checksums and the synthetic fixture tree from the
# same release. The harness verifies the checksums against the migrated DB.
curl -fsSL --retry 3 "https://codeload.github.com/HeyaMedia/HeyaServer/tar.gz/refs/tags/$version" |
  tar -xz -C "$work" --strip-components=1 --wildcards '*/migrations/*' '*/testdata/*'
docker pull postgres:18-alpine
