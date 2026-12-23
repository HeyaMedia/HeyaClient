"""Supply missing static fixture imports without copying private artwork."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
PALETTE = (("18213d", "455990"), ("153338", "11716c"), ("341f3a", "9b547d"), ("372923", "ae7047"))
IMPORT = re.compile(r'''\bfrom\s*["'](\.[^"'\n]*\.webp)["']''')


@lru_cache(maxsize=12)
def tile(size, index):
    background, accent = PALETTE[index]
    pattern = (f"color=c=0x{background}:s={size},"
               f"drawbox=x=iw/5:y=ih/5:w=iw*0.6:h=ih*0.6:c=0x{accent}:t=8,"
               f"drawbox=x=iw*0.4:y=ih*0.4:w=iw*0.2:h=ih*0.2:c=0x{accent}:t=fill")
    draw = ["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", pattern, "-frames:v", "1"]
    if shutil.which("cwebp"):
        # Homebrew's ffmpeg does not write WebP.
        png = subprocess.check_output([*draw, "-c:v", "png", "-f", "image2pipe", "pipe:1"])
        return subprocess.check_output(["cwebp", "-quiet", "-lossless", "-o", "-", "--", "-"], input=png)
    return subprocess.check_output([*draw, "-c:v", "libwebp", "-lossless", "1", "-f", "webp", "pipe:1"])


def supply(source):
    for specifier in IMPORT.findall(source.read_text(encoding="utf-8")):
        path = source.parent / specifier
        if path.is_file():
            continue
        target = path.resolve()
        relative = target.relative_to(ROOT).parts
        if relative[:3] not in (("fixtures", "music", "art"), ("fixtures", "screen", "art")):
            raise SystemExit("Missing artwork outside the fixture trees")
        if relative[1] == "music" or "cast" in relative:
            size = "192x192"
        elif any(k in specifier for k in ("backdrop", "still", "episode", "hero")):
            size = "320x180"
        else:
            size = "160x240"
        image = tile(size, sha256(specifier.encode()).digest()[0] % len(PALETTE))
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            with target.open("xb") as stream:
                stream.write(image)
        except FileExistsError:
            pass


if __name__ == "__main__":
    for folder in ("fixtures/music", "fixtures/screen", "pages/settings"):
        for source in (ROOT / folder).rglob("*.ts*"):
            if source.suffix in (".ts", ".tsx"):
                supply(source)
