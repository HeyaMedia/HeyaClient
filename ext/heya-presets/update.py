"""Fetch the curated archive or audit and curate new projectM snapshots."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from itertools import zip_longest
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import tempfile
import time
from urllib.request import Request, urlopen
import zlib

HERE = Path(__file__).resolve().parent
MANIFEST = HERE / "presets.ts"
CACHE = Path(os.environ.get("HEYA_PRESETS_CACHE", HERE.parents[2] / "target" / "heya-presets"))
PREFIX = "export default "
OWNER = "projectM-visualizer"
PRESET_BUDGET = 10_000_000
TARGET_COUNT = 750


def digest(data):
    return hashlib.sha256(data).hexdigest()


def parse(text):
    return json.loads(text.decode().strip().removeprefix(PREFIX).removesuffix(";"))


def manifest_bytes(repos):
    # One asset per line keeps updates and their checksums easy to review.
    sections = []
    for repo in repos:
        fields = [f"    {json.dumps(key)}: {json.dumps(value, ensure_ascii=False)}," for key, value in repo.items() if key != "assets"]
        rows = ",\n".join("      " + json.dumps(asset, ensure_ascii=False) for asset in repo["assets"])
        sections.append("  {\n" + "\n".join(fields) + f'\n    "assets": [\n{rows}\n    ]\n  }}')
    return (PREFIX + '{\n  "repositories": [\n' + ",\n".join(sections) + "\n  ]\n};\n").encode()


def request(url):
    return urlopen(Request(url, headers={"User-Agent": "Heya-presets"}), timeout=90)


def safe_path(relative):
    path = PurePosixPath(relative)
    if path.is_absolute() or not path.parts or ".." in path.parts or "\\" in relative or ":" in relative:
        raise ValueError(f"Invalid upstream path {relative!r}")
    return path


def asset_refs(repo):
    return [repo["license"], *repo["assets"]]


def asset_file(root, key, relative):
    if key not in {"winamp", "cream", "textures"}:
        raise ValueError(f"Unexpected source {key!r}")
    return root / key / safe_path(relative)


def valid(root, repo):
    for asset in asset_refs(repo):
        path = asset_file(root, repo["key"], asset["path"])
        if not path.is_file() or digest(path.read_bytes()) != asset["sha256"]:
            return False
    return True


def download(repo, temp):
    if not re.fullmatch(r"[a-z-]+", repo["repo"]) or not re.fullmatch(r"[0-9a-f]{40}", repo["commit"]):
        raise ValueError("Invalid upstream repository or commit")
    archive = temp / (repo["key"] + ".tar.gz")
    url = f'https://codeload.github.com/{OWNER}/{repo["repo"]}/tar.gz/{repo["commit"]}'
    with request(url) as body, archive.open("wb") as out:
        shutil.copyfileobj(body, out)
    return archive


def unpack(archive, dest, repo, all_candidates=False):
    selected = None if all_candidates else {asset["path"]: asset["sha256"] for asset in asset_refs(repo)}
    seen = set()
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar:
            root, sep, relative = member.name.partition("/")
            if not sep or not relative or not member.isfile():
                continue
            if selected is not None and relative not in selected:
                continue
            if selected is None and not (
                relative == repo["license"]["path"]
                or relative.lower().endswith(".jpg" if repo["key"] == "textures" else ".milk")
            ):
                continue
            path = asset_file(dest, repo["key"], relative)
            if relative in seen:
                raise ValueError(f"Duplicate path {relative} in {archive}")
            with tar.extractfile(member) as f:
                data = f.read()
            if selected is not None and digest(data) != selected[relative]:
                raise ValueError(f"Checksum mismatch: {repo['key']}/{relative}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            seen.add(relative)
    if selected is not None and seen != selected.keys():
        raise ValueError(f"Missing upstream entries in {archive}: {selected.keys() - seen}")


def fetch():
    text = MANIFEST.read_bytes()
    repos = parse(text)["repositories"]
    root = CACHE / digest(text)
    started = time.monotonic()
    missing = [repo for repo in repos if not valid(root, repo)]
    if missing:
        CACHE.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="fetch-", dir=CACHE) as directory:
            temp = Path(directory)
            with ThreadPoolExecutor(max_workers=len(missing)) as pool:
                archives = list(pool.map(lambda repo: download(repo, temp), missing))
            for repo, archive in zip(missing, archives):
                unpack(archive, temp, repo)
            for repo in missing:
                for asset in asset_refs(repo):
                    target = asset_file(root, repo["key"], asset["path"])
                    target.parent.mkdir(parents=True, exist_ok=True)
                    os.replace(asset_file(temp, repo["key"], asset["path"]), target)
    print(f"MilkDrop cache {'fetched' if missing else 'verified'} in {time.monotonic() - started:.2f}s at {root}")


def visual_failure(row):
    if row["bright"] < 0.012 or row["lit"] < 0.022:
        return "dark"
    if row["white"] > 0.78:
        return "white"
    if row["motion"] < 0.009:
        return "frozen"
    if row["audio"] < 0.009:
        return "low_audio"
    return None


def rejection(row):
    if row["status"] != "load":
        return row["status"]
    if row["fallback"]:
        return "fallback"
    if row["missing"]:
        return "missing"
    return visual_failure(row)


def slug(name):
    return re.sub("[^a-z0-9]+", "-", name.lower()).strip("-")


def signature(path):
    text = path.read_bytes().decode("latin-1").lower()
    # Ignore comments, ratings and formatting. Round literal scalar settings
    # slightly to group variants that only tweak a few decimal places.
    text = re.sub(r"//[^\r\n]*|^frating=.*$", "", text, flags=re.MULTILINE)
    text = re.sub(r"(?<!\w)-?\d+\.\d+", lambda m: f"{float(m[0]):.2f}", text)
    return digest(re.sub(r"\s+", "", text).encode())


def read_results(paths):
    return [json.loads(line) for path in paths for line in path.read_text().splitlines()]


def curate(repos, inputs, rows, preferred=()):
    roots = {repo["key"]: inputs[repo["key"]] for repo in repos}
    files = {path.stem.lower(): path for path in roots["textures"].rglob("*.jpg")}
    chosen = {"winamp": [], "cream": []}
    dropped = []
    used_textures = set()
    names = set()
    signatures = set()
    total_bytes = 0
    preferences = {slug(name) for name in preferred}

    def rank(row):
        path = Path(row["path"])
        return (
            slug(path.stem) in preferences,
            min(row["audio"], 0.22) + min(row["chroma"], 0.23) + min(row["motion"], 0.24),
            path.as_posix().casefold(),
        )

    eligible = {"winamp": [], "cream": []}
    for row in rows:
        key = "winamp" if row["id"].startswith("0-") else "cream"
        reason = rejection(row)
        if key == "cream" and not reason and Path(row["path"]).relative_to(roots[key]).parts[0] == "! Transition":
            reason = "transition"
        if reason:
            dropped.append((row, reason))
        else:
            eligible[key].append(row)

    # Give familiar names the first pass, then take the best candidates across
    # the remaining Cream categories in round-robin order.
    cream_ranked = sorted(eligible["cream"], key=rank, reverse=True)
    familiar = []
    styles = defaultdict(list)
    for row in cream_ranked:
        path = Path(row["path"])
        if slug(path.stem) in preferences:
            familiar.append(row)
        elif re.search(r"[a-zA-Z]", path.stem):
            styles[path.relative_to(roots["cream"]).parts[0]].append(row)
        else:
            dropped.append((row, "anonymous_variant"))
    diverse = [row for group in zip_longest(*styles.values()) for row in group if row is not None]
    candidates = {
        "winamp": sorted(eligible["winamp"], key=rank, reverse=True),
        "cream": familiar + diverse,
    }

    # Never displace a passing original to make room for a Cream preset.
    for key, ranked in candidates.items():
        for row in ranked:
            path = Path(row["path"])
            name = slug(path.stem)
            identity = signature(path)
            if not name or name in names or identity in signatures:
                dropped.append((row, "duplicate"))
                continue
            if key == "cream" and sum(map(len, chosen.values())) >= TARGET_COUNT:
                dropped.append((row, "quality_cut"))
                continue
            data = path.read_bytes()
            amount = len(zlib.compress(data, 9))
            if total_bytes + amount > PRESET_BUDGET:
                if key == "winamp":
                    raise RuntimeError("Passing originals exceed the compressed preset budget")
                dropped.append((row, "size_cut"))
                continue
            textures = {texture for _, texture in row["textures"]}
            if not textures.issubset(files):
                dropped.append((row, "missing_file"))
                continue
            used_textures.update(textures)
            total_bytes += amount
            names.add(name)
            signatures.add(identity)
            chosen[key].append(path)
    for repo in repos:
        key = repo["key"]
        paths = (files[name] for name in used_textures) if key == "textures" else chosen[key]
        repo["assets"] = sorted(
            ({"path": path.relative_to(roots[key]).as_posix(), "sha256": digest(path.read_bytes())} for path in paths),
            key=lambda asset: (PurePosixPath(asset["path"]).name.casefold(), asset["path"]),
        )
        terms = roots[key] / repo["license"]["path"]
        repo["license"]["sha256"] = digest(terms.read_bytes())
    return chosen, dropped


def audit(inputs, work, worker_count, *, frames=30, recheck=True):
    executable_target = CACHE.resolve() / "audit-build"
    env = dict(os.environ, CARGO_TARGET_DIR=str(executable_target))
    subprocess.run(
        ["cargo", "build", "--locked", "--manifest-path", str(HERE / "audit" / "Cargo.toml")],
        env=env,
        check=True,
    )
    binary = executable_target / "debug" / ("heya-preset-audit.exe" if os.name == "nt" else "heya-preset-audit")
    paths = []
    for source, key in enumerate(("winamp", "cream")):
        for index, file in enumerate(sorted(inputs[key].rglob("*.milk"))):
            paths.append(f"{source}-{index}\t{file}\n")
    first_texture = next(inputs["textures"].rglob("*.jpg"), None)
    textures = first_texture.parent if first_texture else inputs["textures"]

    def run(label, entries, frames):
        source = work / f"input-{label}.tsv"
        result = work / f"results-{label}.jsonl"
        source.write_text("".join(entries), encoding="utf-8")
        command = [str(binary), str(textures), str(source), str(result), str(work / "previews"), str(frames)]
        while True:
            count_before = result.stat().st_size if result.exists() else 0
            status = subprocess.run(command).returncode
            if status == 0:
                return result
            if status != 42 or not result.exists() or result.stat().st_size <= count_before:
                raise RuntimeError(f"Preset audit shard {label} exited with status {status}")

    with ThreadPoolExecutor(max_workers=worker_count) as pool:
        results = list(pool.map(lambda i: run(i, paths[i::worker_count], frames), range(worker_count)))
    rows = read_results(results)
    if len(rows) != len(paths):
        raise ValueError(f"Audit recorded {len(rows)} results for {len(paths)} preset paths")
    retry = [
        f"{row['id']}\t{row['path']}\n"
        for row in rows
        if row["id"].startswith("0-")
        and rejection(row) in {"dark", "white", "frozen", "low_audio"}
    ]
    if recheck and retry:
        longer = read_results([run("original-recheck", retry, 120)])
        by_path = {row["path"]: row for row in longer}
        rows = [by_path.get(row["path"], row) for row in rows]
    return rows


def update(worker_count, preferred):
    repos = parse(MANIFEST.read_bytes())["repositories"]
    preceding = [PurePosixPath(asset["path"]).stem for repo in repos if repo["key"] == "cream" for asset in repo["assets"]]
    CACHE.mkdir(parents=True, exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="update-", dir=CACHE.resolve()))
    print(f"Preset update audit records will be kept in {work}", flush=True)
    for repo in repos:
        with request(f'https://api.github.com/repos/{OWNER}/{repo["repo"]}/commits/HEAD') as response:
            repo["commit"] = json.load(response)["sha"]
        unpack(download(repo, work), work, repo, all_candidates=True)
    inputs = {repo["key"]: work / repo["key"] for repo in repos}
    rows = audit(inputs, work, worker_count)
    chosen, dropped = curate(repos, inputs, rows, [*preceding, *preferred])
    (work / "rejections.json").write_text(json.dumps([(row["path"], reason) for row, reason in dropped], indent=2))
    text = manifest_bytes(repos)
    root = CACHE / digest(text)
    for repo in repos:
        for asset in asset_refs(repo):
            target = asset_file(root, repo["key"], asset["path"])
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(asset_file(work, repo["key"], asset["path"]), target)
    verify_work = work / "bundle-check"
    verify_work.mkdir()
    bundled = {repo["key"]: root / repo["key"] for repo in repos}
    for path in bundled.values():
        path.mkdir(parents=True, exist_ok=True)
    checked = audit(bundled, verify_work, worker_count, frames=2, recheck=False)
    broken = [row for row in checked if row["status"] != "load" or row["fallback"] or row["missing"]]
    if broken:
        raise RuntimeError(f"{len(broken)} bundled presets failed with the reduced texture pool. See {verify_work}")
    pending = work / "presets.ts"
    pending.write_bytes(text)
    # The cache and all reports are available before switching the manifest.
    if pending.stat().st_dev == MANIFEST.stat().st_dev:
        os.replace(pending, MANIFEST)
    else:
        with tempfile.NamedTemporaryFile(dir=HERE, prefix="presets-", delete=False) as staged:
            staged.write(text)
        os.replace(staged.name, MANIFEST)
    print(f'Curated {len(chosen["winamp"])} Winamp and {len(chosen["cream"])} Cream presets')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("fetch", "update"))
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--preferred", type=Path, help="JSON array of preset names to prioritize")
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers must be at least 1")
    if args.action == "fetch":
        fetch()
    else:
        preferred = json.loads(args.preferred.read_text()) if args.preferred else ()
        update(args.workers, preferred)


if __name__ == "__main__":
    main()
