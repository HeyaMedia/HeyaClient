"""Prepare disposable admin cases that need records beyond the scanned seed."""
import json
import socket
import threading
from http.server import BaseHTTPRequestHandler
from shutil import copyfile
from subprocess import run
from uuid import UUID, uuid4


def active_scan(sql, db):
    run_id = UUID(sql("""
        WITH running AS (
            INSERT INTO task_runs (library_id, task, manual)
            SELECT id, 'library_scan', true FROM libraries WHERE name = 'Cinema'
            RETURNING id
        )
        SELECT id FROM running
    """, db).strip())

    def advance():
        sql(f"""
            UPDATE task_runs
            SET finished_at = clock_timestamp(), outcome = 'completed',
                added_count = 1, summary = '1 files observed, 0 awaiting processing'
            WHERE id = '{run_id}' AND finished_at IS NULL
        """, db)

    return advance


def library_detail(sql, db, library_id):
    sql(f"""
        INSERT INTO task_runs (library_id, task, queued_at, started_at, finished_at, outcome, summary, manual)
        SELECT {library_id}, 'library_scan', occurred_at, occurred_at, occurred_at,
               CASE WHEN n = 51 THEN 'failed' ELSE 'completed' END,
               CASE WHEN n = 51 THEN 'root_offline' ELSE '1 files observed, 0 awaiting processing' END,
               true
        FROM generate_series(1, 51) AS n
        CROSS JOIN LATERAL (SELECT now() - (51 - n) * interval '1 microsecond' AS occurred_at) AS time;

        INSERT INTO library_files (id, library_path_id, library_id, path, class, size_bytes,
                                   modified_at, content_stamp, status, last_error)
        SELECT uuidv7(), p.id, p.library_id, 'Issue ' || lpad(n::text, 2, '0') || '.mp4',
               'primary', 8, now(), n::text,
               CASE n % 3 WHEN 1 THEN 'error' WHEN 2 THEN 'missing' ELSE 'ok' END,
               CASE n % 3 WHEN 1 THEN 'invalid_media' WHEN 0 THEN 'unrecognized_name' END
        FROM library_paths p CROSS JOIN generate_series(1, 52) AS n
        WHERE p.library_id = {library_id}
        ORDER BY n;
    """, db)


def choice_provider(request_id):
    def outcome(title):
        return json.dumps(dict(request_id=request_id, state="needs_selection", candidates=[
            dict(id=str(uuid4()), kind="movie", title=title, date="1982-06-25", candidate=None),
            dict(id=None, kind="movie", title="Unselectable hit", date=None, candidate=None),
        ])).encode()

    response = outcome("Blade Runner")
    replacement = outcome("Blade Runner (updated)")

    class LookupProvider(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            if self.path != f"/v1/lookups/{request_id}":
                self.send_error(404)
                return
            # Public lookups use the receipt alone. Never forward an account credential.
            if self.headers.get("Authorization"):
                self.send_error(400)
                return
            body = response
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    def advance():
        nonlocal response
        response = replacement

    return LookupProvider, advance


def pretend_router(stack):
    """A router on this computer that speaks NAT-PMP and forwards nothing."""
    router = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    router.bind(("127.0.0.1", 0))

    def answer():
        while True:
            try:
                text, sender = router.recvfrom(100)
            except OSError:
                return
            if text[0] == 2:  # It does not know the newer protocol.
                reply = bytes([0, 129, 0, 1, 0, 0, 0, 1])
            elif text[1] == 0:
                reply = bytes([0, 128, 0, 0, 0, 0, 0, 1, 8, 8, 4, 4])
            else:
                reply = bytes([0, 130, 0, 0, 0, 0, 0, 1]) + text[4:12]
            router.sendto(reply, sender)

    threading.Thread(target=answer, daemon=True).start()
    stack.callback(router.close)
    return "127.0.0.1:%d" % router.getsockname()[1]


def prepare(service, sql, db, files, media_root, items, case, literal, *, stack, loopback):
    data = {}
    actions = {}

    if case == "network":
        service.env["HEYA_TEST_ROUTER"] = pretend_router(stack)
        chain, key = files / "test-chain.pem", files / "test-key.pem"
        run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/CN=heya.test",
             "-addext", "subjectAltName=DNS:heya.test", "-keyout", key, "-out", chain], check=True, capture_output=True)
        data["chain"], data["key"] = chain.read_text(), key.read_text()
    if case == "known-as":
        album = sql("""
            UPDATE entities SET title = 'ヘビーローテーション', display_title = 'ヘビーローテーション' WHERE id = (
                SELECT e.id FROM entities e JOIN libraries l ON l.id = e.library_id
                WHERE e.kind = 'album' AND e.available AND l.removed_at IS NULL ORDER BY e.id LIMIT 1
            ) RETURNING id
        """, db).split()[0]
        sql(f"""
            INSERT INTO entity_names (entity_id, position, name, language, source)
            VALUES ({literal(album)}, 1, 'Heavy Rotation', 'en', 'release')
        """, db)
        data["album"] = album
    if case == "registration-disabled":
        service.env["HEYA_LIBRARY_ROOTS"] = ""
    if case in ("registration", "registration-disabled", "relocate", "library-detail", "markers", "streaming"):
        media = files / "admin-media"
        media.mkdir()
        source = media_root / "media/video/res/test-480p.mp4"
        name = "Admin Series - S01E01.mp4" if case == "markers" else "Admin Film (2020).mp4"
        copyfile(source, media / name)
        data["root"] = str(media)
    if case == "relocate":
        empty = files / "admin-empty"
        empty.mkdir()
        data["empty_root"] = str(empty)

    if case == "registration":
        sql("""
            INSERT INTO task_runs (library_id, task, finished_at, outcome, summary, manual)
            SELECT id, 'library_scan', now(), 'failed', 'root_offline', true
            FROM libraries WHERE name = 'Cinema'
        """, db)
    if case == "dashboard":
        sql("""
            INSERT INTO audit_log (action, object_type, object_key)
            SELECT 'scan.requested', 'river_job', n::text FROM generate_series(1, 55) AS n
        """, db)
    if case in ("markers", "library-detail", "streaming"):
        name = {"markers": "Admin Series", "library-detail": "Admin Films", "streaming": "Streams"}[case]
        kind = "tv" if case == "markers" else "movies"
        library = json.loads(service.cli("library", "add", name, kind, media))
        service.cli("library", "scan", name, timeout=60)
        data["library"] = library
        if case == "streaming":
            service.cli("user", "grant", "test-viewer", name)
            data["file"] = sql(f"""
                SELECT id FROM library_files
                WHERE library_id = {literal(library)} AND class = 'primary' AND status = 'ok'
            """, db).strip()
        if case == "library-detail":
            library_detail(sql, db, literal(library))
    if case in ("metadata-choice", "metadata-refresh"):
        service.cli("library", "configure", "Cinema", "--enrich", "true")
    if case == "metadata-refresh":
        # The seeded titles already wait for a check. The test asks for one itself.
        sql("UPDATE entity_metadata SET next_retry_at = NULL WHERE match_state = 'ready'", db)
    if case == "metadata-choice":
        request_id = str(uuid4())
        sql(f"""
            INSERT INTO entity_metadata (entity_id, match_state, language, lookup_request_key, last_error)
            VALUES ({literal(items['blade-runner'])}, 'needs_review', 'en-US', {literal(request_id)}, NULL),
                   ({literal(items['blade-runner-2049'])}, 'failed', 'en-US', NULL, 'request_expired')
            ON CONFLICT (entity_id) DO UPDATE SET
                match_state = excluded.match_state, language = excluded.language,
                lookup_request_key = excluded.lookup_request_key, last_error = excluded.last_error,
                provider_entity_key = NULL, document_key = NULL, refreshed_at = NULL,
                refresh_request_key = NULL, next_retry_at = NULL
        """, db)
        handler, actions["advance_metadata"] = choice_provider(request_id)
        service.env["HEYA_METADATA_URL"] = stack.enter_context(loopback(handler))
    return data, actions
