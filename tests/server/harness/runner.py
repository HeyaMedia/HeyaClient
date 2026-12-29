"""Run client tests against one disposable Heya server per test file."""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, ExitStack, suppress
from datetime import datetime, timedelta, timezone
from fcntl import flock, LOCK_EX, LOCK_SH
from functools import partial
import gzip
from hashlib import sha256, sha384
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import select
import shutil
import signal
import socket
import ssl
from stat import S_IMODE, S_IRWXU, S_IWGRP, S_IWOTH, S_IWUSR, S_ISDIR, S_ISLNK
import subprocess as sp
import sys
import tempfile
from threading import Event, Lock, Thread
from time import monotonic, sleep
from urllib.parse import parse_qs, urlsplit
from uuid import NAMESPACE_URL, uuid4, uuid5

from diagnostics import Trace, publish
from frontend_playback import seed_playback_media, verify_play_intent
from frontend_podcasts import localize_audio, podcast_server, seed_podcasts
from frontend_readers import READER_BOOKS, seed_reader_books

APP = Path(__file__).resolve().parents[3]
ROOT = APP.parent
SERVER = Path(os.environ.get("HEYA_TEST_SERVER_SOURCE", ROOT / "backend")).resolve()
DATA = SERVER / "testdata"
LAST_GOOD = ROOT / "target/heya-last-good"
LIBRARIES = dict(movies="Cinema", tv="Shows", anime="Anime", music="Records", books="Shelf", audiobooks="Audiobooks")
PAGING = "Paging"
LONG_SEASON = 205
VIEWER_GRANTS = ("movies", "tv", "music", "books")
MEDIA_DIRS = ("library", "media")
SEED = "heya_client_seed"
RESERVED_PORTS = {3070, 3071, 5470}
HOP_HEADERS = {"connection", "keep-alive", "proxy-connection", "proxy-authorization",
               "proxy-authenticate", "te", "trailer", "transfer-encoding", "upgrade"}


def local_port(url):
    target = urlsplit(url)
    if target.hostname != "127.0.0.1" or not target.port or target.port in RESERVED_PORTS:
        raise ValueError("The frontend harness requires an isolated loopback port")
    return target.port


def elapsed(label, start):
    print(f"{label}: {monotonic() - start:.3f}s\n", end="", flush=True)


def binary_hash(path):
    digest = sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def save_last_good(binary, cache):
    mtimes = {}
    for folder in (ROOT / "backend/src", ROOT / "backend/migrations"):
        for path in sorted(folder.rglob("*")):
            with suppress(FileNotFoundError):
                if path.is_file():
                    mtimes[path.relative_to(ROOT).as_posix()] = path.stat().st_mtime_ns
    metadata = dict(built_at=datetime.fromtimestamp(binary.stat().st_mtime, timezone.utc).isoformat(),
                    saved_at=datetime.now(timezone.utc).isoformat(), sha256=binary_hash(binary), file_mtimes_ns=mtimes)
    cache.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="heya-last-good-", dir=cache.parent) as temp:
        staged = Path(temp) / "heya"
        shutil.copy2(binary, staged)
        note = staged.with_suffix(".json")
        note.write_text(json.dumps(metadata, indent=2) + "\n")
        with cache.with_suffix(".lock").open("a") as lock:
            flock(lock, LOCK_EX)
            staged.replace(cache)
            note.replace(cache.with_suffix(".json"))


def copy_executable(source, dest):
    if not source.is_file() or not os.access(source, os.X_OK):
        raise RuntimeError(f"Not an executable file: {source}")
    # Keep one executable for the entire run, even if a concurrent build replaces its source.
    shutil.copy2(source, dest)


def load_last_good(cache, dest):
    try:
        with cache.with_suffix(".lock").open("a") as lock:
            flock(lock, LOCK_SH)
            metadata = json.loads(cache.with_suffix(".json").read_text())
            built_at = datetime.fromisoformat(metadata["built_at"])
            age = datetime.now(timezone.utc) - built_at
            copy_executable(cache, dest)
            if binary_hash(dest) != metadata["sha256"]:
                raise ValueError("executable hash differs from its manifest")
    except (OSError, KeyError, TypeError, ValueError, RuntimeError) as error:
        raise RuntimeError(f"Cannot use cached Heya executable {cache}: {error}. Run a successful build to refresh it.") from error
    return built_at, timedelta(seconds=max(0, int(age.total_seconds())))


def select_binary(binary, last_good, dest, log):
    if binary:
        source = binary.expanduser().resolve()
        copy_executable(source, dest)
        message = f"Using supplied Heya executable {source} (skipped Heya build)"
    else:
        start = monotonic()
        args = ["cargo", "build", "--locked", "-p", "heya", "--bin", "heya", "--message-format=json-render-diagnostics"]
        with command(args, log=log, cwd=ROOT) as proc:
            status = proc.wait()
        elapsed("Build Heya", start)
        if status:
            if not last_good:
                raise RuntimeError(f"Heya build failed. See {log}")
            try:
                built_at, age = load_last_good(LAST_GOOD, dest)
            except RuntimeError as error:
                raise RuntimeError(f"Heya build failed. See {log}. {error}") from None
            message = (f"WARNING: Heya build failed. Using {LAST_GOOD} from {built_at.isoformat()} ({age} old). "
                       "This binary may not contain current server changes.")
        else:
            source = None
            with log.open() as stream:
                for line in stream:
                    if not line.startswith("{"):
                        continue
                    with suppress(json.JSONDecodeError):
                        event = json.loads(line)
                        if event.get("reason") == "compiler-artifact" and event["executable"] and event["target"]["name"] == "heya":
                            source = Path(event["executable"])
            if not source:
                raise RuntimeError(f"Cargo did not report a Heya executable. See {log}")
            copy_executable(source, dest)
            save_last_good(dest, LAST_GOOD)
            message = f"Saved Heya executable to {LAST_GOOD}"
    with log.open("a") as stream:
        print(message, file=stream)
    print(message, flush=True)


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def nullable(value):
    return "NULL" if value is None else literal(value)


def checked_symlinks(root):
    for path in root.rglob("*"):
        if path.is_symlink() and (path.readlink().is_absolute() or not path.resolve().is_relative_to(root)):
            raise ValueError(f"Fixture symlink leaves the disposable media tree: {path.relative_to(root)}")


def clone_files(source, dest):
    for folder in MEDIA_DIRS:
        shutil.copytree(source / folder, dest / folder, symlinks=True)
    checked_symlinks(dest)


def localize_library_links(root, folder):
    library = root / "library" / folder
    fixtures = library / ".heya-fixtures"
    copies = {}
    for link in sorted(library.rglob("*")):
        if not link.is_symlink():
            continue
        target = link.resolve(strict=True)
        if target.is_relative_to(library):
            continue
        if not target.is_relative_to(root) or not target.is_file():
            raise ValueError(f"Invalid media fixture target: {link.relative_to(root)}")
        if target not in copies:
            fixtures.mkdir(exist_ok=True)
            copy = fixtures / f"{len(copies)}-{target.name}"
            shutil.copy2(target, copy)
            copies[target] = copy
        link.unlink()
        link.symlink_to(os.path.relpath(copies[target], link.parent))


def media_entries(root):
    for folder in MEDIA_DIRS:
        tree = root / folder
        yield tree
        if not tree.is_symlink():
            yield from tree.rglob("*")


def set_media_writable(root, writable):
    for path in media_entries(root):
        mode = path.lstat().st_mode
        if S_ISLNK(mode):
            continue
        if writable:
            mode |= S_IRWXU if S_ISDIR(mode) else S_IWUSR
        else:
            mode &= ~(S_IWUSR | S_IWGRP | S_IWOTH)
        path.chmod(S_IMODE(mode))


def media_stamps(root):
    stamps = {}
    for path in media_entries(root):
        # Include directory entries, link identities, and targets inside the tree.
        # Leave atime out so playback and scans can read the corpus in parallel.
        try:
            info = path.lstat()
        except FileNotFoundError:
            continue
        stamps[path.relative_to(root)] = (info.st_dev, info.st_ino, info.st_ctime_ns, info.st_mtime_ns,
                                        info.st_size, info.st_mode)
    return stamps


def verify_shared_media(root, expected, label, stop):
    current = media_stamps(root)
    if current == expected:
        return
    stop.set()
    changes = sorted(path for path in expected.keys() | current.keys() if expected.get(path) != current.get(path))
    sample = ", ".join(str(path) for path in changes[:5])
    raise RuntimeError(f"Shared media changed during {label} ({len(changes)} entries): {sample}. "
                       "Use --private-media for tests that edit the media corpus.")


def scan_library(service, name):
    probe = {LIBRARIES["movies"]: ["--probe-limit", "200"], PAGING: ["--probe-limit", "0"]}
    return service.cli("library", "scan", name, *probe.get(name, []), timeout=180)


def prepare_private_media(service, sql, database, seed_root, files, label, log):
    start = monotonic()
    clone_files(seed_root, files)
    set_media_writable(files, True)
    elapsed(f"{label} private media copy", start)
    original = literal(str(seed_root) + os.sep)
    private = literal(str(files) + os.sep)
    sql(f"""
        WITH moved AS (
            UPDATE library_paths
            SET path = {private} || substr(path, length({original}) + 1)
            WHERE starts_with(path, {original})
            RETURNING id
        )
        DELETE FROM libraries_config c USING moved
        WHERE c.library_path_id = moved.id AND c.key = 'scan_root_identity'
    """, database)
    start = monotonic()
    with log.open("w") as stream:
        for name in (*LIBRARIES.values(), PAGING):
            stream.write(scan_library(service, name))
    elapsed(f"{label} private media rescan", start)


def resolve_item(sql, selector):
    library, folder = selector["path"].split("/", 1)
    name = PAGING if library == "movies-paging" else LIBRARIES[library]
    path = literal(folder)
    kind = literal({"tv": "series", "anime": "series"}.get(selector["kind"], selector["kind"]))
    number = int(selector["number"]) if "number" in selector else "NULL"
    season = int(selector["season"]) if "season" in selector else "NULL"
    rows = sql(f"""
        WITH RECURSIVE tree(id, parent_id) AS (
            SELECT e.id, e.parent_id FROM entity_files link
            JOIN entities e ON e.id = link.entity_id
            JOIN library_files f ON f.id = link.file_id
            JOIN libraries l ON l.id = f.library_id
            WHERE l.name = {literal(name)} AND l.removed_at IS NULL AND f.status <> 'missing'
              AND (f.path = {path} OR starts_with(f.path, {path} || '/'))
            UNION
            SELECT e.id, e.parent_id FROM tree t JOIN entities e ON e.id = t.parent_id
        )
        SELECT e.id FROM tree t JOIN entities e ON e.id = t.id
        LEFT JOIN tv_seasons s ON s.id = e.id
        LEFT JOIN tv_episodes ep ON ep.id = e.id
        LEFT JOIN music_tracks track ON track.id = e.id
        LEFT JOIN tv_seasons parent ON parent.id = e.parent_id
        WHERE e.kind = {kind} AND e.available
          AND ({number} IS NULL OR coalesce(s.season_number, ep.episode_number, track.track_number) = {number})
          AND ({season} IS NULL OR parent.season_number = {season})
    """, SEED).splitlines()
    if len(rows) != 1:
        raise ValueError(f"Expected one scanned record for {selector['path']} ({selector['kind']}, {number}), got {rows}")
    return rows[0]


def metadata_details(item, record, imdb):
    fields = [("genre", value) for value in dict.fromkeys(record["genres"])]
    if record.get("overview"):
        fields.append(("overview", record["overview"]))
    if imdb is not None:
        fields.append(("rating_imdb", imdb / 10))
    releases = record["detail"].get("data", {}).get("releases", [])
    certification = next((release["certification"] for release in releases
                          if release["region"] == "US" and release.get("certification")), None)
    if certification:
        fields.append(("content_rating", certification))
    sizes = {"poster": "w342", "backdrop": "w1280"}
    for image in record["artwork"]:
        category = image["category"]
        if image["source"] != "tmdb" or category not in sizes:
            raise ValueError(f"Unsupported metadata fixture artwork: {image}")
        fields.append((f"artwork_{category}", f"https://image.tmdb.org/t/p/{sizes[category]}{image['path']}"))
    if not fields:
        return ""
    values = ",\n".join(f"({literal(key)}, {n}, {literal(value)})"
                        for n, (key, value) in enumerate(fields, 10_000))
    return f"""
        INSERT INTO entities_details (entity_id, key, ordinal, value)
        SELECT {item}, d.key, d.ordinal, d.value FROM (VALUES {values}) AS d(key, ordinal, value)
        WHERE NOT EXISTS (
            SELECT FROM entities_details local WHERE local.entity_id = {item} AND local.key = d.key
              AND (d.key IN ('overview', 'rating_imdb') OR (d.key = 'genre' AND local.value = d.value))
        );
    """


def metadata_relationships(item, relationships):
    statements = []
    for role in ("cast", "crew"):
        for ordinal, credit in enumerate(relationships.get(role, [])):
            person = literal(uuid5(NAMESPACE_URL, f"heya:frontend:person:{credit['person']}"))
            statements.append(f"""
                INSERT INTO people (id, name, photo)
                VALUES ({person}, {literal(credit['name'])}, {nullable(credit.get('photo'))})
                ON CONFLICT (id) DO NOTHING;
                INSERT INTO credits (entity_id, person_id, role, character, job, department, ordinal)
                VALUES ({item}, {person}, {literal(role)}, {nullable(credit.get('character'))},
                        {nullable(credit.get('job'))}, {nullable(credit.get('department'))}, {ordinal});
            """)
    if collection := relationships.get("collection"):
        list_id = literal(uuid5(NAMESPACE_URL, f"heya:frontend:collection:{collection['id']}"))
        statements.append(f"""
            INSERT INTO lists (id, type, name, collection_key)
            VALUES ({list_id}, 'collection', {literal(collection['label'])}, {literal(collection['id'])})
            ON CONFLICT (id) DO NOTHING;
            INSERT INTO list_items (list_id, entity_id, position)
            SELECT {list_id}, {item}, coalesce(max(position) + 1, 0) FROM list_items WHERE list_id = {list_id};
        """)
    return "\n".join(statements)


def enrich(sql, data_dir):
    data = json.loads((DATA / "metadata/v1.json").read_text())
    if data["version"] != 1:
        raise ValueError("Unsupported test metadata version")
    items = {}
    for name, selector in (READER_BOOKS | data["items"]).items():
        items[name] = resolve_item(sql, selector)
        if "edition" not in selector:
            continue
        item = literal(items[name])
        provider_id = str(uuid5(NAMESPACE_URL, f"heya:frontend:edition:{name}"))
        record = {
            "id": provider_id, "language": "en-US", "ids": {}, "aliases": [], "genres": [],
            "ratings": [], "artwork": [], "counts": {}, "evidence": {}, "policy": 1,
            "detail": {"kind": selector["kind"], "data": {}},
            **selector["edition"]["record"],
        }
        document_key = uuid4().hex
        document = data_dir / "metadata" / document_key[-2:] / f"{document_key}.json.gz"
        document.parent.mkdir(parents=True, exist_ok=True)
        with gzip.open(document, "wt", encoding="utf-8") as stream:
            json.dump({"record": record, "revision": 1, "available_languages": ["en-US"]}, stream)

        rating = next((100 * row["value"] / row["scale"] for row in record["ratings"]
                       if row["system"] == "imdb"), None)
        title = literal(record["title"])
        sql(f"""
            INSERT INTO entity_metadata (entity_id, provider_entity_key, match_state, language, document_key, refreshed_at)
            VALUES ({item}, {literal(provider_id)}, 'ready', 'en-US', {literal(document_key)}, now())
            ON CONFLICT (entity_id) DO UPDATE SET
                provider_entity_key = excluded.provider_entity_key, match_state = excluded.match_state,
                language = excluded.language, document_key = excluded.document_key, refreshed_at = excluded.refreshed_at;
            UPDATE entities SET release_date = {nullable(record.get('date'))}, rating = {nullable(rating)},
                audience_rating = {nullable(rating)}, sort_title = heya_search_fold({title}),
                search_terms = CASE WHEN display_title = {title} THEN search_terms
                                    ELSE heya_search_fold(concat_ws(' ', {title}, search_terms)) END,
                display_title = {title}, changed_at = now()
            WHERE id = {item};
            {metadata_details(item, record, rating)}
            {metadata_relationships(item, selector.get('credits', {}))}
        """, SEED)
    return items



def verify_migrations(sql):
    expected = {}
    for path in sorted((SERVER / "migrations").glob("*.sql")):
        if path.name.endswith(".down.sql"):
            continue
        version = int(path.name.split("_", 1)[0])
        if version in expected:
            raise RuntimeError(f"Duplicate version {version} in backend/migrations")
        expected[version] = sha384(path.read_bytes()).hexdigest()
    applied = {}
    for row in sql("SELECT version || ':' || encode(checksum, 'hex') FROM _sqlx_migrations WHERE success", SEED).splitlines():
        version, checksum = row.split(":", 1)
        applied[int(version)] = checksum
    if expected != applied:
        missing = sorted(expected.keys() - applied.keys())
        extra = sorted(applied.keys() - expected.keys())
        changed = sorted(v for v in expected.keys() & applied.keys() if expected[v] != applied[v])
        raise RuntimeError("Heya executable's embedded migrations differ from backend/migrations "
                           f"(missing versions {missing}, extra versions {extra}, changed checksums {changed}). "
                           "Build or select a binary from this migration revision.")


def seed(Service, base, sql, root, log, extra=None, files=None):
    root.mkdir()
    sql(f"CREATE DATABASE {SEED}")
    service = Service("heya", f"{base}/{SEED}", HEYA_LIBRARY_ROOTS=str(root), HEYA_DATA_DIR=str(root / "data"))
    with log.open("w") as stream:
        stream.write(service.cli("migrate", timeout=90))
        try:
            verify_migrations(sql)
        except RuntimeError as error:
            print(error, file=stream)
            raise
        print("Embedded migrations match backend/migrations", file=stream)
    clone_files(DATA, root)
    # The scanner only publishes playable files. Replace the corpus's text
    # placeholders in this disposable copy, preserving names and sidecars.
    clip = root / "media/video/test-fixture.mkv"
    # A 30-minute resume point must stay inside the movie. Keep the fixture
    # small by encoding a single black frame per second with silent audio.
    sp.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i", "color=s=320x180:r=1",
            "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "3600", "-c:v", "libx264",
            "-preset", "ultrafast", "-c:a", "aac", clip], check=True, timeout=60)
    # The generated server videos last two minutes. These tests resume after
    # four to thirty minutes, even when every short sample has been generated.
    long_titles = {"Blade Runner (1982)", "Blade Runner 2049 (2017)", "Breaking Bad (2008)", "Severance (2022)"}
    for folder in ("movies", "tv", "anime"):
        for path in (root / "library" / folder).rglob("*.mkv"):
            title = path.relative_to(root / "library" / folder).parts[0]
            if title in long_titles or (path.stat().st_size == 8 and path.read_bytes() == b"fixture\n"):
                path.unlink()
                path.symlink_to(os.path.relpath(clip, path.parent))
    seed_reader_books(root / "library")
    seed_playback_media(root / "library")
    if files:
        files(root / "library")
    # The source movie corpus has fewer than 60 results. Scan extra playable
    # files in the disposable copy to cross the real client's page boundary.
    movies = root / "library/movies"
    source = "../../media/video/res/test-480p.mp4"
    for title in [*(f"Page Sample {n:02d}" for n in range(1, 61)), "Zebra Crossing"]:
        (movies / f"{title} (2020).mp4").symlink_to(source)

    # A release build cannot redirect an artwork provider to the test server.
    # Give the first Home card a real local poster for the palette requests.
    shutil.copyfile(DATA / "art/heya-zebra-poster.png", movies / "Zebra Crossing (2020)-poster.png")

    # Keep deep paging in an admin-only library so the viewer corpus still spans two pages.
    paging = root / "library/movies-paging"
    paging.mkdir()
    prefixes = ["2 Signal", "Amber", "Blue", "Copper", "Distant", "Echo", "Falling", "Glass",
                "Hollow", "Iron", "Jade", "Kindred", "Lunar", "Midnight", "Northern", "Open",
                "Paper", "Red", "Silent", "Tidal", "Under", "Velvet", "Winter", "Yellow", "Zero"]
    for prefix in prefixes:
        for n in range(1, 25):
            (paging / f"{prefix} {n:02d} ({2000 + n}).mp4").symlink_to(source)

    # One season longer than a detail page (200 children), so a season pages its episodes.
    season = root / "library/tv/Long Haul (2015)/Season 01"
    season.mkdir(parents=True)
    for n in range(1, LONG_SEASON + 1):
        (season / f"Long Haul - S01E{n:03d}.mp4").symlink_to("../../" + source)

    # A black PQ clip has real 10-bit HDR stream metadata for the scanner to probe.
    hdr = root / "media/video/test-pq.mp4"
    sp.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=320x180:r=24",
            "-t", "1", "-vf", "format=yuv420p10le", "-c:v", "libx264", "-x264-params",
            "colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc", "-movflags", "+write_colr", hdr], check=True)
    (movies / "HDR Crossing (2020).mp4").symlink_to("../../media/video/test-pq.mp4")

    libraries = [(kind, kind, name) for kind, name in LIBRARIES.items()]
    libraries.append(("movies-paging", "movies", PAGING))
    for folder, _, _ in libraries:
        localize_library_links(root, folder)
    # Freeze before scanning because permission changes change the file stamp.
    set_media_writable(root, False)
    with log.open("a") as stream:
        for folder, kind, name in libraries:
            stream.write(service.cli("library", "add", name, kind, root / "library" / folder))
            stream.write(scan_library(service, name))
            roots = int(sql(f"""
                SELECT count(*) FROM entities e JOIN libraries l ON l.id = e.library_id
                WHERE l.name = {literal(name)} AND l.removed_at IS NULL AND e.available AND e.parent_id IS NULL
            """, SEED))
            minimum = {"movies": 62, "movies-paging": len(prefixes) * 24}.get(folder, 1)
            if roots < minimum:
                raise RuntimeError(f"Synchronous scan of {name} produced {roots} roots, expected at least {minimum}. See {log}")
    items = enrich(sql, root / "data")
    accounts = {role: dict(username=f"test-{role}", password=secrets.token_urlsafe(24)) for role in ("admin", "viewer")}
    for role, credentials in accounts.items():
        flags = ["--admin"] if role == "admin" else []
        sp.run([service.binary, "user", "add", credentials["username"], "--password-stdin", *flags],
               input=credentials["password"] + "\n", text=True, env=service.env, check=True, stdout=sp.DEVNULL)
        for kind in LIBRARIES if role == "admin" else VIEWER_GRANTS:
            service.cli("user", "grant", credentials["username"], LIBRARIES[kind])
        if role == "admin":
            service.cli("user", "grant", credentials["username"], PAGING)
    if extra:
        extra(service, sql, items, accounts, log.with_name("seed-server.log"))
    if sql("SELECT count(*) FROM account_sessions", SEED) != "0":
        raise RuntimeError("The template contains login sessions")
    sql(f"ALTER DATABASE {SEED} WITH ALLOW_CONNECTIONS false")
    return items, accounts


@contextmanager
def command(args, *, log, cwd, env=None):
    with log.open("wb") as stream:
        proc = sp.Popen(args, cwd=cwd, env=env, stdout=stream, stderr=sp.STDOUT, start_new_session=True)
        try:
            yield proc
        finally:
            with suppress(ProcessLookupError):
                os.killpg(proc.pid, signal.SIGTERM)
            try:
                proc.wait(timeout=10)
            except sp.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()


@contextmanager
def serve(service, log, cwd=None, listen="127.0.0.1:0"):
    args = [service.binary, "--log-json", "serve", "--listen", listen]
    with command(args, log=log, cwd=cwd or service.env["HEYA_LIBRARY_ROOTS"], env=service.env) as proc:
        deadline = monotonic() + 15
        while monotonic() < deadline and proc.poll() is None:
            for line in log.read_text().splitlines():
                with suppress(ValueError, KeyError):
                    address = json.loads(line)["fields"]["address"]
                    url = "http://" + address
                    conn = HTTPConnection("127.0.0.1", local_port(url), timeout=1)
                    try:
                        conn.request("GET", "/health/ready")
                        if conn.getresponse().status == 200:
                            break
                    except (OSError, HTTPException):
                        pass
                    finally:
                        conn.close()
            else:
                sleep(0.025)
                continue
            break
        else:
            raise RuntimeError(f"Heya did not become ready. See {log}")
        yield url


def start_worker(stack, service, cwd, log):
    args = [service.binary, "--log-json", "worker"]
    proc = stack.enter_context(command(args, cwd=cwd, log=log, env=service.env))
    deadline = monotonic() + 10
    while monotonic() < deadline and proc.poll() is None:
        if '"message":"worker started"' in log.read_text():
            return None
        sleep(0.05)
    raise RuntimeError(f"Worker did not become ready. See {log}")


def quiet_log(self, *_):
    pass


class FixtureServer(ThreadingHTTPServer):
    # Python 3.12 and 3.13 queue just five connections. A screenful of art
    # can fill that backlog before a queue edit reaches the proxy.
    request_queue_size = socket.SOMAXCONN


@contextmanager
def loopback(handler, tls=None, port=0):
    with FixtureServer(("127.0.0.1", port), handler) as server:
        scheme = "https" if tls else "http"
        url = f"{scheme}://127.0.0.1:{server.server_port}"
        local_port(url)
        if tls:
            server.socket = tls.wrap_socket(server.socket, server_side=True)
        thread = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        try:
            yield url
        finally:
            server.shutdown()
            thread.join()


@contextmanager
def artwork(root):
    # Use the same debug-only provider redirect as backend/tests/artwork.py.
    # Its trust root and key live only in this test run's temporary directory.
    ca, ca_key, cert, key, csr, config = (root / f for f in ("ca.pem", "ca.key", "art.pem", "art.key", "art.csr", "art.ext"))
    config.write_text("subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\n")
    commands = (
        ("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=Heya Test Root", "-keyout", ca_key, "-out", ca),
        ("req", "-new", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=127.0.0.1", "-keyout", key, "-out", csr),
        ("x509", "-req", "-in", csr, "-CA", ca, "-CAkey", ca_key, "-CAcreateserial", "-days", "1", "-extfile", config, "-out", cert),
    )
    for args in commands:
        sp.run(["openssl", *args], check=True, capture_output=True)
    images = {path.name: path.read_bytes() for path in (DATA / "art").glob("*.png")}

    class Art(BaseHTTPRequestHandler):
        log_message = quiet_log

        def do_GET(self):
            match = re.fullmatch(r"/t/p/(?:w\d+|original)/([\w.-]+)", self.path)
            data = images.get(match[1]) if match else None
            if not data:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    with loopback(Art, tls) as url:
        yield dict(HEYA_ARTWORK_TEST_ORIGIN=url, HEYA_ARTWORK_TEST_CA=str(ca))


def api_request(port, path, method="GET", token=None, body=None):
    target = urlsplit(path)
    if target.netloc or not target.path.startswith("/v1/"):
        raise ValueError("Control requests must address the disposable API")
    headers = {"Content-Type": "application/json"} if body is not None else {}
    if token:
        headers["Authorization"] = "Bearer " + token
    conn = HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, json.dumps(body) if body is not None else None, headers)
        response = conn.getresponse()
        data = response.read()
        return dict(status=response.status, data=json.loads(data) if data else None)
    finally:
        conn.close()


def accept_albums(sql, name):
    """Leave two albums as the server's own rule accepts them, with what an undo needs."""
    sql("""
        CREATE TEMP TABLE chosen AS
            SELECT e.id, gen_random_uuid() AS record, row_number() OVER (ORDER BY e.id) AS place
            FROM entities e JOIN libraries l ON l.id = e.library_id
            WHERE e.kind = 'album' AND e.available AND l.removed_at IS NULL ORDER BY e.id LIMIT 2;
        INSERT INTO entity_metadata (entity_id, match_state) SELECT id, 'needs_review' FROM chosen
            ON CONFLICT (entity_id) DO UPDATE SET match_state = 'needs_review', provider_entity_key = NULL,
                document_key = NULL, review_choice_key = NULL, lookup_request_key = NULL;
        INSERT INTO metadata_undo (batch_id, root_id, entity_id, rule, accepted_at, choice_key, had_row,
                match_state, attempts)
            SELECT '01a2b000-0000-7000-8000-00005afe0001', id, id, 'album_sure', now() - place * interval '1 minute',
                'select:' || record, true, 'needs_review', 0 FROM chosen;
        UPDATE entity_metadata m SET match_state = 'ready', provider_entity_key = c.record,
            review_choice_key = 'select:' || c.record FROM chosen c WHERE m.entity_id = c.id;
    """, name)


@contextmanager
def proxy(upstream, accounts, actions=None, *, podcast_audio=None, listen=0):
    port = local_port(upstream)
    control = "/__heya_test/" + secrets.token_urlsafe(24)
    lock, closing, away = Lock(), Event(), Event()
    # Web sockets get through only for a test that asks for them.
    sockets = Event()
    rules, told = [], []
    trace = Trace()
    save_trace = actions.pop("save_trace", None) if actions else None
    # How films and songs arrive: "rate" in bytes a second, 0 to freeze them, or
    # "gone" for a server that cannot reach its files.
    media = {"rate": None, "gone": False}

    def api(path, method="GET", token=None, body=None):
        finish = trace.start(method, path, "test")
        try:
            reply = api_request(port, path, method, token, body)
        except Exception:
            finish("disconnected")
            raise
        finish(reply["status"])
        return reply

    def wait_for_job(job_id, token, timeout):
        path = f"/v1/admin/jobs/{int(job_id)}"
        deadline = monotonic() + min(60, max(1, timeout))
        while monotonic() < deadline and not closing.is_set():
            result = api(path, token=token)
            row = result["data"]
            if result["status"] != 200 or row["state"] in ("completed", "cancelled", "discarded"):
                return result
            closing.wait(0.15)
        return dict(status=408, data={"code": "job_wait_timeout"})

    def attend(token):
        with suppress(OSError), socket.create_connection(("127.0.0.1", port), timeout=10) as line:
            key = base64.b64encode(secrets.token_bytes(16)).decode()
            line.sendall((f"GET /v1/events/ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: Upgrade\r\n"
                          f"Upgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n"
                          f"Sec-WebSocket-Protocol: heya.events.v1, heya.bearer.{token}\r\n\r\n").encode())
            line.settimeout(0.5)
            while not closing.is_set():
                try:
                    if not line.recv(65536):
                        return
                except TimeoutError:
                    # An empty masked pong keeps the line open.
                    line.sendall(b"\x8a\x80\0\0\0\0")

    class Proxy(BaseHTTPRequestHandler):
        log_message = quiet_log

        def tunnel(self):
            with suppress(OSError), socket.create_connection(("127.0.0.1", port), timeout=10) as line:
                head = f"{self.command} {self.path} HTTP/1.1\r\n" + "".join(
                    f"{name}: {value}\r\n" for name, value in self.headers.items())
                line.sendall((head + "\r\n").encode("latin-1"))
                ends = {line: self.connection, self.connection: line}
                while not closing.is_set() and not away.is_set():
                    for ready in select.select(list(ends), [], [], 0.2)[0]:
                        data = ready.recv(65536)
                        if not data:
                            return
                        ends[ready].sendall(data)
            self.close_connection = True

        def end_headers(self):
            origin = self.headers.get("Origin", "")
            if re.fullmatch(r"https?://(?:127\.0\.0\.1|localhost)(?::\d+)?", origin):
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            super().end_headers()

        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, Range")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.end_headers()

        def reply(self, status, data):
            body = json.dumps(data).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def handle_control(self, body):
            command = json.loads(body)
            if command["action"] == "failure":
                trace.capture(command)
                return self.reply(200, None)
            if command["action"] == "accounts":
                return self.reply(200, accounts)
            if command["action"] == "faults":
                with lock:
                    rules[:] = command["rules"]
                return self.reply(200, None)
            if command["action"] == "away":
                # Every connection of the app ends, as when the server is off.
                away.set() if command["away"] else away.clear()
                return self.reply(200, None)
            if command["action"] == "media":
                media.update(rate=command.get("rate"), gone=bool(command.get("gone")))
                return self.reply(200, None)
            if command["action"] == "sockets":
                sockets.set()
                return self.reply(200, None)
            if command["action"] == "attend":
                # A second person whose app is connected.
                Thread(target=attend, args=(command["token"],), daemon=True).start()
                return self.reply(200, None)
            if command["action"] == "tell":
                with lock:
                    told.append(command["text"])
                return self.reply(200, None)
            if command["action"] == "told":
                with lock:
                    waiting, told[:] = list(told), []
                return self.reply(200, waiting)
            if command["action"] == "login":
                credentials = accounts[command["account"]]
                result = api("/v1/sessions", "POST", body={**credentials, "client_name": "Heya client tests"})
                return self.reply(result["status"], {**result["data"], "username": credentials["username"]})
            if command["action"] == "api":
                return self.reply(200, api(command["path"], command["method"], command.get("token"), command.get("body")))
            if command["action"] == "wait_job":
                return self.reply(200, wait_for_job(command["id"], command["token"], command["timeout"]))
            if actions and command["action"] in actions:
                return self.reply(200, actions[command["action"]]())
            self.reply(400, {"code": "unknown_test_command"})

        def send_response(self, code, message=None):
            self.status = code
            super().send_response(code, message)

        def forward(self):
            if self.path == control:
                return self.dispatch()
            finish = trace.start(self.command, self.path, "app")
            self.status = "disconnected"
            try:
                return self.dispatch()
            finally:
                finish(self.status)

        def dispatch(self):
            route = urlsplit(self.path)
            if route.netloc or not route.path.startswith("/"):
                self.send_error(400)
                return
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length) if length else None
            if self.path == control and self.command == "POST":
                with suppress(BrokenPipeError, ConnectionResetError):
                    self.handle_control(body)
                return
            if away.is_set():
                with suppress(OSError):
                    self.connection.shutdown(socket.SHUT_RDWR)
                return
            if sockets.is_set() and self.headers.get("Upgrade", "").lower() == "websocket":
                return self.tunnel()
            query = parse_qs(route.query, keep_blank_values=True)
            with lock:
                rule = next((r for r in rules if r.get("times", 1) > 0
                             and (r["path"] == route.path or
                                  r["path"].endswith("*") and route.path.startswith(r["path"][:-1]))
                             and r.get("method", "GET") == self.command
                             and all(query.get(k) == [v] for k, v in r.get("query", {}).items())), None)
                if rule and "times" in rule:
                    rule["times"] -= 1
            lose = rule and rule.get("lose")
            if rule and not lose:
                if rule.get("stall"):
                    closing.wait()
                    return
                if rule.get("drop"):
                    with suppress(OSError):
                        self.connection.shutdown(socket.SHUT_RDWR)
                    return
                if "status" in rule:
                    with suppress(BrokenPipeError, ConnectionResetError):
                        self.reply(rule["status"], {"code": "injected_failure"})
                    return
                if closing.wait(rule["delay"] / 1000):
                    return

            map_audio = (podcast_audio and self.command != "HEAD" and
                         (route.path == "/v1/podcasts" or route.path.startswith("/v1/podcasts/")))
            omitted = HOP_HEADERS | {"host", "origin"}
            if map_audio:
                omitted.add("accept-encoding")
            headers = {k: v for k, v in self.headers.items() if k.lower() not in omitted}
            if map_audio:
                headers["Accept-Encoding"] = "identity"
            conn = HTTPConnection("127.0.0.1", port, timeout=45)
            try:
                try:
                    conn.request(self.command, self.path, body, headers)
                    response = conn.getresponse()
                except (OSError, HTTPException):
                    self.send_error(502)
                    return
                if lose:
                    while response.read1(65536):
                        pass
                    with suppress(OSError):
                        self.connection.shutdown(socket.SHUT_RDWR)
                    return
                if (map_audio and 200 <= response.status < 300 and
                        response.getheader("Content-Type", "").partition(";")[0] == "application/json"):
                    # Route fixture audio at the app-facing boundary. The control API still reads raw URLs.
                    limit = 2 * 1024 * 1024
                    payload = response.read(limit + 1)
                    if len(payload) > limit:
                        self.send_error(502, "Podcast fixture response exceeds the proxy limit")
                        return
                    try:
                        data = json.loads(payload)
                    except (ValueError, UnicodeError):
                        self.send_error(502, "Invalid podcast fixture response")
                        return
                    localize_audio(data, podcast_audio)
                    self.reply(response.status, data)
                    return
                kind = response.getheader("Content-Type", "").lower()
                plays = kind.startswith(("video/", "audio/")) or "mpegurl" in kind
                if plays and media["gone"]:
                    self.reply(503, {"code": "service_unavailable"})
                    return
                self.send_response(response.status)
                for key, value in response.getheaders():
                    if key.lower() not in HOP_HEADERS and not key.lower().startswith("access-control-"):
                        self.send_header(key, value)
                self.end_headers()
                if self.command != "HEAD":
                    while not away.is_set():
                        rate = media["rate"] if plays else None
                        if plays and media["gone"]:
                            # The body ends early, as when a read of the share fails.
                            with suppress(OSError):
                                self.connection.shutdown(socket.SHUT_RDWR)
                            return
                        if rate == 0:
                            if closing.wait(0.05):
                                return
                            continue
                        data = response.read1(max(256, rate // 20) if rate else 65536)
                        if not data:
                            break
                        self.wfile.write(data)
                        if rate and closing.wait(len(data) / rate):
                            return
            except (OSError, HTTPException):
                pass  # The client may cancel a request or close the test app mid-response.
            finally:
                conn.close()

        do_GET = do_HEAD = do_POST = do_DELETE = do_PUT = do_PATCH = forward

    with loopback(Proxy, port=listen) as url:
        try:
            yield url, control
        finally:
            closing.set()
            if save_trace:
                save_trace(trace)


def run_nsh(path, target, headless, log, stop=None):
    args = ["./scripts/nsh", "test", str(path.relative_to(APP))]
    if target:
        args += ["--target", target]
    if headless:
        args += ["--headless"]
    start = monotonic()
    with command(args, log=log, cwd=APP) as proc:
        if stop is None:
            status = proc.wait(timeout=900)
        else:
            while (status := proc.poll()) is None:
                if stop.wait(0.2):
                    return 130
                if monotonic() - start > 900:
                    raise sp.TimeoutExpired(args, 900)
    elapsed(path.name, start)
    if os.environ.get("GITHUB_ACTIONS"):
        # Never publish screen dumps, API responses or generated credentials.
        for line in log.read_text().splitlines():
            if line.startswith("✗ ") or re.match(r"^\s+at .*\(tests/.*:\d+:\d+\)$", line):
                print(line, flush=True)
    else:
        print(log.read_text(), end="", flush=True)
    return status


def playback_self_test(sql, database, url, viewer):
    files = sql(f"""
        SELECT f.id FROM library_files f JOIN libraries l ON l.id = f.library_id
        WHERE l.name = {literal(LIBRARIES['movies'])} AND l.removed_at IS NULL
          AND f.path = 'Page Sample 01 (2020).mp4' AND f.status = 'ok' AND f.probed_at IS NOT NULL
    """, database).splitlines()
    if len(files) != 1:
        raise RuntimeError(f"Playback self-test expected one inspected sample MP4, got {len(files)}")
    route = f"/v1/files/{files[0]}"
    start = monotonic()
    port = local_port(url)
    login = api_request(port, "/v1/sessions", "POST", body={**viewer, "client_name": "Playback self-test"})
    if login["status"] != 200:
        raise RuntimeError(f"Playback self-test login returned HTTP {login['status']}")
    token = login["data"]["token"]
    playback = api_request(port, route + "/playback", "POST", token, {})
    if playback["status"] != 201:
        raise RuntimeError(f"Playback self-test start returned HTTP {playback['status']} "
                           f"({playback['data'].get('code', 'unknown')})")
    stream = playback["data"]["url"]
    if not stream.startswith(route + "/content?"):
        raise RuntimeError("Playback self-test expected a direct stream for the sample MP4")
    conn = HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request("GET", stream)
        response = conn.getresponse()
        if response.status != 200 or response.read()[4:8] != b"ftyp":
            raise RuntimeError(f"Playback self-test expected MP4 bytes, got HTTP {response.status}")
    finally:
        conn.close()
    close = api_request(port, f"/v1/playback/{playback['data']['id']}", "DELETE", token)
    if close["status"] != 204:
        raise RuntimeError(f"Playback self-test close returned HTTP {close['status']}")
    elapsed("Playback self-test passed (201 Created, 200 MP4, 204 Closed)", start)
    return 0


def play_intent_self_test(items, url, viewer):
    port = local_port(url)
    login = api_request(port, "/v1/sessions", "POST", body={**viewer, "client_name": "Play intent self-test"})
    if login["status"] != 200:
        raise RuntimeError(f"Play intent self-test login returned HTTP {login['status']}")
    token = login["data"]["token"]
    verify_play_intent(items, lambda path, method="GET", body=None: api_request(port, path, method, token, body))
    return 0


def with_clone(Service, base, sql, index, root, stamps, items, accounts, provider, run, args, logs, stop):
    if stop.is_set():
        return 130
    test_file, case = run
    admin_case = case if test_file and test_file.name == "Admin.server.test.tsx" else None
    name = f"heya_client_{index}"
    label = (test_file.name if test_file else "Playback self-test") + (f" [{case}]" if case else "")
    seed_root = root / SEED
    files = root / name
    start = monotonic()
    sql(f"CREATE DATABASE {name} TEMPLATE {SEED}")
    elapsed(f"{label} database clone", start)
    try:
        files.mkdir()
        service = Service("heya", f"{base}/{name}", HEYA_LIBRARY_ROOTS=str(files),
                          HEYA_DATA_DIR=str(files / "data"),
                          # Nobody answers here. A test must never reach the real router.
                          HEYA_TEST_ROUTER="127.0.0.1:9", **provider)
        media_root = seed_root
        if args.private_media:
            prepare_private_media(service, sql, name, seed_root, files, label, logs / f"{index}-rescan.log")
            media_root = files
        shutil.copytree(seed_root / "data" / "metadata", files / "data" / "metadata")
        with ExitStack() as stack:
            fixtures = {}
            actions = {}
            feeds, podcast_audio = [], {}
            if test_file and test_file.name == "Casting.server.test.tsx":
                # Only a debug server accepts a loopback stand-in. The Linux job
                # blocks all external traffic, so its synthetic receiver on the
                # standard Cast port is guaranteed to be unreachable.
                if os.environ.get("GITHUB_ACTIONS") and os.environ.get("SERVER_IMAGE_ROOT"):
                    fixtures["receiver"] = f"fd{secrets.token_hex(1)}:{secrets.token_hex(2)}:{secrets.token_hex(2)}::1"
                else:
                    service.env["HEYA_TEST_CAST_STANDIN"] = "1"
                    fixtures["receiver"] = "127.0.0.1"
            if test_file and test_file.name == "ServerListening.server.test.tsx":
                feeds, podcast_audio = stack.enter_context(podcast_server(loopback, quiet_log))
                seed_podcasts(sql, literal, name, feeds, accounts["viewer"]["username"])
            if admin_case:
                from frontend_admin import prepare
                fixtures, actions = prepare(service, sql, name, files, media_root, items, admin_case, literal,
                                            stack=stack, loopback=loopback)
            start = monotonic()
            running = [serve(service, logs / f"{index}-heya.log", cwd=files)]
            upstream = running[0].__enter__()
            stack.callback(lambda: running and running.pop().__exit__(None, None, None))

            def restart_server():
                # As a new version does: away for a few seconds, the same address.
                running.pop().__exit__(None, None, None)
                sleep(4)
                again = serve(service, logs / f"{index}-heya-{monotonic():.0f}.log", cwd=files,
                              listen=upstream.removeprefix("http://"))
                again.__enter__()
                running.append(again)

            if os.environ.get("HEYA_TEST_FAILURES"):
                actions["save_trace"] = lambda trace: trace.save(logs, index)
            actions["restart_server"] = restart_server
            actions["accept_albums"] = lambda: accept_albums(sql, name)
            actions["empty_server"] = lambda: sql("UPDATE libraries SET removed_at = now() WHERE removed_at IS NULL", name)
            actions["start_worker"] = lambda: start_worker(stack, service, files, logs / f"{index}-worker.log")
            url, control = stack.enter_context(proxy(upstream, accounts, actions, podcast_audio=podcast_audio))
            elapsed(f"{label} server ready", start)
            if test_file is None:
                if args.play_intent_self_test:
                    return play_intent_self_test(items, url, accounts["viewer"])
                return playback_self_test(sql, name, url, accounts["viewer"])
            if admin_case == "dashboard":
                from frontend_admin import active_scan
                actions["advance_scan"] = active_scan(sql, name)
            with tempfile.TemporaryDirectory(prefix=f"heya-server-test-{case or 'file'}-", dir=APP / ".nsh") as temporary:
                stage = Path(temporary)
                (stage / "server.json").write_text(json.dumps(dict(url=url, control=control, items=items,
                                                                 target=args.target, case=case, fixtures=fixtures,
                                                                 diagnostics=bool(os.environ.get("HEYA_TEST_FAILURES")),
                                                                 podcasts=[feed.config() for feed in feeds])))
                (stage / "configure.ts").write_text('import config from "./server.json";\n'
                    'import { configureServerTests } from "../../tests/support/server";\nconfigureServerTests(config);\n')
                entry = stage / test_file.name
                entry.write_text('import "./configure";\nimport '
                                 + json.dumps("../../" + test_file.relative_to(APP).as_posix()) + ";\n")
                try:
                    return run_nsh(entry, args.target, args.headless, logs / f"{index}-nsh.log", stop)
                finally:
                    shutil.rmtree(APP / ".nsh/test" / stage.name, ignore_errors=True)
    finally:
        try:
            sql(f"DROP DATABASE {name} WITH (FORCE)")
        finally:
            shutil.rmtree(files, ignore_errors=True)
            verify_shared_media(seed_root, stamps, label, stop)


def main():
    wall = monotonic()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="*", help="Test paths relative to frontend/")
    parser.add_argument("--all", action="store_true", help="Find and run all *.server.test.tsx files")
    parser.add_argument("--jobs", type=int, choices=range(1, 5), help="Maximum concurrent database clones (default 2 with --all, otherwise 1)")
    parser.add_argument("--case", action="append", help="Run only the named isolated cases in the selected files")
    parser.add_argument("--target", choices=["web", "macos"])
    parser.add_argument("--headless", action="store_true", help="Keep the selected target off screen")
    parser.add_argument("--baseline", action="store_true", help="Also time the stubbed discovery test")
    parser.add_argument("--private-media", action="store_true", help="Copy and rescan the media for each selected run")
    checks = parser.add_mutually_exclusive_group()
    checks.add_argument("--self-test", action="store_true", help="Start and read playback of a scanned file on a clone")
    checks.add_argument("--play-intent-self-test", action="store_true", help="Check the fixtures and POST /v1/play on a clone")
    binaries = parser.add_mutually_exclusive_group()
    binaries.add_argument("--binary", type=Path, help="Use this Heya executable and skip the Heya build")
    binaries.add_argument("--last-good", action="store_true", help="Use target/heya-last-good if the Heya build fails")
    args = parser.parse_args()
    if args.target == "macos":
        args.headless = True
        # The native players stay off in tests without these.
        os.environ.setdefault("HEYA_NATIVE_AUDIO_TESTS", "1")
        os.environ.setdefault("HEYA_NATIVE_VIDEO_TESTS", "1")
    if args.headless and not args.target:
        parser.error("--headless requires --target")
    if args.all and args.files:
        parser.error("--all cannot be combined with explicit files")
    self_test = args.self_test or args.play_intent_self_test
    if self_test:
        if args.files or args.all or args.case or args.target or args.baseline:
            parser.error("Self-tests run independently of client tests")
        files = []
    elif args.all:
        files = sorted(path.resolve() for path in APP.rglob("*.server.test.tsx")
                       if not any(part.startswith(".") for part in path.relative_to(APP).parts))
        if not files:
            parser.error("No server test files found")
    else:
        # A bare name is one of tests/server.
        files = [(APP / (file if (APP / file).is_file() else f"tests/server/{file}")).resolve()
                 for file in args.files or ["ServerDiscovery.server.test.tsx"]]
    for file in files:
        if not file.is_relative_to(APP) or not file.is_file() or not file.name.endswith((".server.test.tsx", ".server.test.ts")):
            parser.error(f"Expected a .server.test.tsx or .server.test.ts file inside frontend/: {file}")
    runs = [(None, None)] if self_test else []
    for file in files:
        manifest = file.with_suffix("").with_suffix(".cases.json")
        cases = json.loads(manifest.read_text()) if manifest.is_file() else [None]
        if len(set(cases)) != len(cases) or any(case is not None and not re.fullmatch(r"[a-z][a-z0-9-]*", case) for case in cases):
            parser.error(f"Expected unique case names in {manifest}")
        runs.extend((file, case) for case in cases if not args.case or case in args.case)
    if not runs or args.case and set(args.case) != {case for _, case in runs}:
        parser.error("The selected files do not contain all requested cases")
    jobs = min(len(runs), args.jobs or (2 if args.all else 1))

    (APP / ".nsh").mkdir(exist_ok=True)
    logs = Path(tempfile.mkdtemp(prefix="heya-frontend-server-logs-"))
    print(f"Logs: {logs}", flush=True)
    failures = 0
    with ExitStack() as stack:
        temp = stack.enter_context(tempfile.TemporaryDirectory(prefix="heya-client-server-"))
        root = Path(temp).resolve()
        binary = root / "heya"
        select_binary(args.binary, args.last_good, binary, logs / "build.log")

        from disposable import Service as MediaServer, postgres
        Service = partial(MediaServer, executable=binary)

        if args.baseline:
            failures += bool(run_nsh(APP / "tests/ServerDiscovery.test.tsx", args.target, args.headless, logs / "baseline.log"))
        start = monotonic()
        base, sql = stack.enter_context(postgres())
        local_port(base)
        items, accounts = seed(Service, base, sql, root / SEED, logs / "seed.log")
        stamps = media_stamps(root / SEED)
        elapsed("Seed template (including PostgreSQL startup)", start)
        stop = Event()
        with artwork(root) as provider, ThreadPoolExecutor(max_workers=jobs) as pool:
            start = monotonic()
            pending = [pool.submit(with_clone, Service, base, sql, index, root, stamps, items, accounts,
                                   provider, run, args, logs, stop) for index, run in enumerate(runs, 1)]
            try:
                for index, ((file, case), result) in enumerate(zip(runs, pending), 1):
                    label = file.name if file else "Playback self-test"
                    if case:
                        label += f" [{case}]"
                    try:
                        failed = result.result()
                    except Exception as error:
                        if not os.environ.get("GITHUB_ACTIONS"):
                            raise RuntimeError(f"{label} failed") from error
                        label += f" ({type(error).__name__})"
                        failed = True
                    if failed:
                        failures += 1
                        prefix = "::error::" if os.environ.get("GITHUB_ACTIONS") else ""
                        print(f"{prefix}{label} failed", flush=True)
                        if directory := os.environ.get("HEYA_TEST_FAILURES"):
                            publish(directory, logs, index, label)
            finally:
                stop.set()
            elapsed(f"{len(runs)} test runs (up to {jobs} concurrent)", start)
    elapsed("Total wall time", wall)
    return int(bool(failures))


def interrupt(*_):
    raise KeyboardInterrupt


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, interrupt)
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except RuntimeError as error:
        sys.exit(str(error))
