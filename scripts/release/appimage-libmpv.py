"""Put libmpv and the libraries only it needs into an AppDir, with their notices."""
from pathlib import Path
import re
import shutil
import subprocess
import sys

# Drivers, the display and audio servers, and the base C libraries must be the
# system's own.
HOST = re.compile(
    r"^(ld-linux.*|lib(c|m|dl|rt|pthread|resolv|util|nsl|gcc_s|stdc\+\+|z|GL|GLX|GLdispatch|EGL|OpenGL|gbm"
    r"|drm(_\w+)?|vulkan|X11|X11-xcb|xcb(-\w+)?|wayland-\w+|asound|pulse|pulse-simple|pulsecommon-[\d.]+"
    r"|pipewire-[\d.]+|jack|dbus-1|systemd|udev|usb-1\.0|fontconfig|freetype|harfbuzz|fribidi|expat)\.so.*)$"
)


def closure(path):
    """The libraries the loader finds for `path`."""
    found = {}
    for line in subprocess.check_output(["ldd", str(path)], text=True).splitlines():
        if "not found" in line:
            sys.exit(f"{path}: {line.strip()}")
        if match := re.match(r"\s*(\S+) => (\S+) ", line):
            found[match[1]] = Path(match[2])
    return found


def package_of(path):
    for pattern in (str(path.resolve()), f"*/{path.resolve().name}"):
        result = subprocess.run(["dpkg-query", "-S", pattern], capture_output=True, text=True)
        if result.returncode == 0:
            return result.stdout.split(":")[0]
    sys.exit(f"No package owns {path}")


def main(appdir, executable):
    listing = subprocess.check_output(["/sbin/ldconfig", "-p"], text=True)
    libmpv = Path(re.search(r"libmpv\.so\.2 .*=> (\S+)", listing)[1])
    # What the app links (GTK and all it needs) is on every system that runs it.
    system = closure(executable)
    wanted = {
        name: path
        for name, path in closure(libmpv).items()
        if name not in system and not HOST.match(name)
    }
    wanted["libmpv.so.2"] = libmpv

    target = executable.parent / "lib"
    target.mkdir()
    packages = set()
    for name, path in wanted.items():
        shutil.copyfile(path.resolve(), target / name)
        (target / name).chmod(0o755)
        subprocess.run(["patchelf", "--set-rpath", "$ORIGIN", str(target / name)], check=True)
        packages.add(package_of(path))

    # The notices, and the exact source package of each binary.
    notices = appdir / "usr" / "share" / "doc" / "heya" / "bundled"
    notices.mkdir(parents=True)
    rows = []
    for package in sorted(packages):
        rows.append(subprocess.check_output(
            ["dpkg-query", "-W", "-f", "${Package} ${Version} (source: ${source:Package} ${source:Version})", package],
            text=True,
        ))
        shutil.copyfile(Path("/usr/share/doc") / package / "copyright", notices / f"{package}.copyright")
    (notices / "PACKAGES.txt").write_text("Ubuntu packages bundled with Heya:\n" + "\n".join(rows) + "\n")
    print(f"Bundled {len(wanted)} libraries")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
