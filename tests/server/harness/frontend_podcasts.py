"""Synthetic, loopback-only feeds and enclosures for client tests."""
from contextlib import contextmanager, suppress
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from http.server import BaseHTTPRequestHandler
import re
import subprocess
from uuid import UUID


DURATION = 12
FIXTURE_ORIGIN = "https://heya-listening.example.com"
SHOWS = (
    ("signal-desk", "Signal Desk", 113),
    ("harbor-notes", "Harbor Notes", 5),
    ("garden-log", "Garden Log", 2),
)


def wire_id(domain, feed_key, episode_key=""):
    """The server's public ID of a show or an episode, made from its keys."""
    key = feed_key.encode("ascii")
    raw = bytearray(sha256(domain + len(key).to_bytes(8, "big") + key + episode_key.encode()).digest()[:16])
    raw[6] = (raw[6] & 0x0f) | 0x80
    raw[8] = (raw[8] & 0x3f) | 0x80
    return str(UUID(bytes=bytes(raw)))


@dataclass(frozen=True)
class Feed:
    key: str
    title: str
    count: int

    @property
    def id(self):
        return wire_id(b"heya:podcast:", self.feed_key)

    @property
    def url(self):
        return f"{FIXTURE_ORIGIN}/feeds/{self.key}.xml"

    @property
    def feed_key(self):
        return sha256(self.url.encode()).hexdigest()

    @property
    def summary(self):
        return f"Short recordings from {self.title}."

    def config(self):
        return dict(id=self.id, title=self.title, feedUrl=self.url, episodeCount=self.count)

    def episodes(self):
        for number in range(self.count, 0, -1):
            guid = f"{self.key}-{number}"
            yield dict(
                source_key=sha256(f"id:{guid}".encode()).hexdigest(),
                title=f"Episode {number}", summary=f"Recording {number} from {self.title}.",
                date=datetime(2024, 1, 1, tzinfo=timezone.utc) + timedelta(days=number),
                audio=f"{FIXTURE_ORIGIN}/audio/{guid}.mp3",
            )

    def rows(self, literal):
        # The tables of migration 0087. The server asks the made-up address only in 2099.
        far = "'2099-01-01'"
        yield f"""INSERT INTO podcast_feeds
            (feed_key, feed_url, title, publisher, summary, language, checked_at, whole_at, due_at)
            VALUES ({literal(self.feed_key)}, {literal(self.url)}, {literal(self.title)}, 'Heya Tests',
                {literal(self.summary)}, 'en', now(), now(), {far})"""
        episodes = ", ".join(
            "(" + ", ".join((
                literal(wire_id(b"heya:podcast-episode:", self.feed_key, episode["source_key"])),
                literal(self.feed_key), literal(episode["source_key"]), literal(episode["title"]),
                literal(episode["summary"]), literal(episode["date"].isoformat()), str(DURATION),
                literal(episode["audio"]))) + ")"
            for episode in self.episodes())
        yield f"""INSERT INTO podcast_episodes
            (id, feed_key, episode_key, title, summary, published_at, duration_seconds, audio_url)
            VALUES {episodes}"""


@contextmanager
def podcast_server(loopback, quiet_log):
    audio = subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=16000",
         "-t", str(DURATION), "-c:a", "libmp3lame", "-b:a", "16k", "-f", "mp3", "pipe:1"],
        check=True, stdout=subprocess.PIPE,
    ).stdout
    feeds = [Feed(*show) for show in SHOWS]
    enclosure_paths = {
        episode["audio"]: episode["audio"].removeprefix(FIXTURE_ORIGIN)
        for feed in feeds for episode in feed.episodes()
    }
    paths = set(enclosure_paths.values())

    class Podcasts(BaseHTTPRequestHandler):
        log_message = quiet_log

        def do_GET(self):
            if self.path not in paths:
                self.send_error(404)
                return
            length = len(audio)
            start, end = 0, length - 1
            span = self.headers.get("Range")
            if span:
                match = re.fullmatch(r"bytes=(\d{0,10})-(\d{0,10})", span)
                if match and match[1]:
                    start = int(match[1])
                    end = min(end, int(match[2])) if match[2] else end
                elif match and match[2] and int(match[2]):
                    start = max(0, length - int(match[2]))
                else:
                    start = length
                if start > end:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{length}")
                    self.end_headers()
                    return
            self.send_response(206 if span else 200)
            self.send_header("Content-Type", "audio/mpeg")
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range")
            if span:
                self.send_header("Content-Range", f"bytes {start}-{end}/{length}")
            self.end_headers()
            if self.command == "GET":
                with suppress(BrokenPipeError, ConnectionResetError):
                    self.wfile.write(audio[start:end + 1])

        do_HEAD = do_GET

    with loopback(Podcasts) as origin:
        yield feeds, {url: origin + path for url, path in enclosure_paths.items()}


def seed_podcasts(sql, literal, database, feeds, username):
    for feed in feeds:
        for statement in feed.rows(literal):
            sql(statement, database)

    values = ",\n".join(f"({literal(feed.feed_key)}, {literal(feed.url)})" for feed in feeds)
    count = int(sql(f"""
        WITH inserted AS (
            INSERT INTO podcast_state (account_id, feed_key, feed_url, subscribed)
            SELECT a.id, f.feed_key, f.feed_url, true
            FROM accounts a CROSS JOIN (VALUES {values}) AS f(feed_key, feed_url)
            WHERE a.username = {literal(username)} AND NOT a.disabled AND NOT a.is_admin
            RETURNING account_id
        )
        SELECT count(*) FROM inserted
    """, database))
    if count != len(feeds):
        raise RuntimeError(f"Expected {len(feeds)} podcast subscriptions for the fixture viewer, got {count}")


def localize_audio(data, enclosures):
    if isinstance(data, dict):
        audio = data.get("audio_url")
        if isinstance(audio, str) and audio in enclosures:
            data["audio_url"] = enclosures[audio]
        for value in data.values():
            localize_audio(value, enclosures)
    elif isinstance(data, list):
        for value in data:
            localize_audio(value, enclosures)
