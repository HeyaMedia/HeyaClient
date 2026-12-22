"""Copy Homebrew's libmpv and what it needs into a macOS app, then sign the app again."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

SYSTEM = ("/usr/lib/", "/System/")


def run(*args):
    return subprocess.check_output(args, text=True)


def references(library):
    """The libraries `library` names, without the system's and itself."""
    names = [line.split()[0] for line in run("otool", "-L", str(library)).splitlines()[1:]]
    own = run("otool", "-D", str(library)).splitlines()[1:]
    return [name for name in names if not name.startswith(SYSTEM) and name not in own]


def rpaths(library):
    lines = run("otool", "-l", str(library)).splitlines()
    return [lines[i + 2].split()[1] for i, line in enumerate(lines) if line.endswith("cmd LC_RPATH")]


def locate(name, loader, prefix):
    """The file a reference of `loader` stands for."""
    folder = str(loader.parent)
    if name.startswith("@rpath/"):
        rest = name.removeprefix("@rpath/")
        roots = [p.replace("@loader_path", folder) for p in rpaths(loader)]
        for root in [*roots, folder, str(prefix / "lib")]:
            if (path := Path(root) / rest).is_file():
                return path.resolve()
    elif (path := Path(name.replace("@loader_path", folder))).is_file():
        return path.resolve()
    sys.exit(f"{loader} needs {name}, which was not found")


def version(text):
    return tuple(int(part) for part in text.split("."))


def minimum_os(library):
    words = run("otool", "-l", str(library)).split()
    return version(words[words.index("minos") + 1])


def main(app, identity):
    prefix = Path(run("brew", "--prefix").strip())
    library = prefix / "lib" / "libmpv.2.dylib"
    if not library.is_file():
        sys.exit("Install libmpv first: brew install mpv")
    frameworks = app / "Contents" / "Frameworks"
    frameworks.mkdir(exist_ok=True)

    names = {library.resolve(): library.name}
    changes = {}
    pending = [library.resolve()]
    while pending:
        source = pending.pop()
        changes[source] = {}
        for reference in references(source):
            target = locate(reference, source, prefix)
            if target == source:
                continue
            if target not in names:
                name = Path(reference).name
                if name in names.values():
                    sys.exit(f"Two libraries are named {name}")
                names[target] = name
                pending.append(target)
            changes[source][reference] = names[target]

    bundled = []
    for source, name in names.items():
        copy = frameworks / name
        shutil.copyfile(source, copy)
        copy.chmod(0o755)
        args = ["install_name_tool", "-id", f"@loader_path/{name}"]
        for old, new in changes[source].items():
            args += ["-change", old, f"@loader_path/{new}"]
        # It warns that the old signature is void; the signing below replaces it.
        subprocess.run([*args, str(copy)], check=True, stderr=subprocess.DEVNULL)
        bundled.append(copy)

    # Record each formula and version, for the source of these binaries.
    cellar = (prefix / "Cellar").resolve()
    formulae = sorted({" ".join(source.relative_to(cellar).parts[:2]) for source in names})
    (app / "Contents" / "Resources" / "bundled-libraries.txt").write_text(
        "Homebrew formulae whose libraries are in Contents/Frameworks:\n" + "\n".join(formulae) + "\n"
    )

    # The app needs the newest macOS that any of these libraries needs.
    info = app / "Contents" / "Info.plist"
    with info.open("rb") as stream:
        plist = plistlib.load(stream)
    declared = version(plist.get("LSMinimumSystemVersion", "0"))
    newest = max([declared, *map(minimum_os, bundled)])
    plist["LSMinimumSystemVersion"] = ".".join(map(str, newest))
    with info.open("wb") as stream:
        plistlib.dump(plist, stream)

    # Sign the libraries first: the app's signature seals theirs.
    options = [] if identity == "-" else ["--options", "runtime", "--timestamp"]
    for path in [*bundled, app]:
        subprocess.run(["codesign", "--force", "--sign", identity, *options, str(path)], check=True)
    size = sum(os.path.getsize(p) for p in bundled) // 1_000_000
    print(f"Bundled {len(bundled)} libraries ({size} MB), for macOS {plist['LSMinimumSystemVersion']} or later.")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), sys.argv[2])
