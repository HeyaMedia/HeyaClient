# Shared by the packaging scripts in this folder. Source it from the client root.

python=$(command -v python3 || command -v python)
version=$("$python" -c 'import json; print(json.load(open("nsh.json"))["version"])' | tr -d '\r')
id=media.heya.client
icon=$PWD/assets/mark.svg

# The first argument of every packaging script: where the packages go.
out=${1:?usage: $0 DIRECTORY}
mkdir -p "$out"
out=$(cd -- "$out" && pwd -P)

# Fail when a packaging run changed a lock file.
locks=(nsh.lock ext/heya-native/Cargo.lock)
lock_sums=$(cat "${locks[@]}" | git hash-object --stdin)
check_locks() {
    [[ $(cat "${locks[@]}" | git hash-object --stdin) == "$lock_sums" ]] ||
        { echo 'Packaging changed a lock file. Commit the updated locks first.' >&2; exit 1; }
}

# Copy the license notices and texts into DIRECTORY.
add_licenses() {
    mkdir -p "$1/licenses"
    cp LICENSES.md "$1/"
    if [[ -f LICENSE ]]; then cp LICENSE "$1/"; fi
    cp packaging/licenses/* "$1/licenses/"
}
