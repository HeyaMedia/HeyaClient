"""Failure reports for the disposable server. Never copy the raw log directory."""
from collections import deque
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from threading import Lock
from time import monotonic
from urllib.parse import parse_qs, urlsplit


# Leave out arbitrary query values, headers, bodies, storage and control URLs.
BROWSE = {"view", "part", "group", "field", "order", "sort", "limit", "offset", "role"}


def route(path):
    url = urlsplit(path)
    if not url.path.startswith("/v1/"):
        return "[other]"
    parts = [part if re.fullmatch(r"[a-z][a-z_-]{0,20}|[0-9]+|[a-f0-9-]{36}", part) else ":id"
             for part in url.path[4:].split("/")]
    result = "/v1/" + "/".join(parts)
    if result == "/v1/browse":
        query = [f"{key}={value}" for key, values in parse_qs(url.query).items() for value in values
                 if key in BROWSE and re.fullmatch(r"[a-z0-9_-]{1,32}", value)]
        if query:
            result += "?" + "&".join(query)
    return result


def safe_text(value):
    # Input values and error dumps have no place in public artifacts.
    if re.search(r"(?i)password|token|secret|authorization|cookie|bearer|private key|://|signature=|/\S*\?", value):
        return "[redacted]"
    # Keep the control name when its test ID ends in a generated UUID.
    value = re.sub(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", "[uuid]", value[:500])
    return re.sub(r"[a-zA-Z0-9_+=-]{32,}", "[id]", value)


def visible(nodes):
    # Keep only layout properties. Never copy input values, accessibility
    # labels, URLs or other text if the toolkit adds them in a future release.
    result = []
    for node in nodes or []:
        if node.get("hidden"):
            continue
        frame = {k: v for k, v in node["frame"].items()
                 if k in ("x", "y", "width", "height") and isinstance(v, (int, float))}
        view = dict(type=node["type"], frame=frame)
        if test_id := node.get("testID"):
            view["id"] = safe_text(test_id)
        if node.get("clipped"):
            view["clipped"] = True
        if children := visible(node.get("children")):
            view["children"] = children
        result.append(view)
    return result


def server_log(source, dest):
    with source.open(errors="replace") as lines, dest.open("w") as output:
        for line in lines:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            fields = event.get("fields", {})
            record = {key: event[key] for key in ("timestamp", "level", "target") if key in event}
            for key in ("message", "method", "status", "elapsed_ms", "duration_ms", "error_code"):
                if key in fields:
                    record[key] = safe_text(str(fields[key]))
            if "path" in fields:
                record["path"] = route(fields["path"])
            print(json.dumps(record), file=output)


class Trace:
    def __init__(self):
        self.lock = Lock()
        self.recent = deque(maxlen=100)
        self.failures = []

    def start(self, method, path, source):
        row = dict(time=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
                   source=source, method=method, route=route(path), status="pending")
        with self.lock:
            self.recent.append(row)
        start = monotonic()

        def finish(status):
            with self.lock:
                row.update(status=status, elapsed_ms=round((monotonic() - start) * 1000, 1))
        return finish

    def capture(self, command):
        with self.lock:
            recent = [dict(row) for row in self.recent]
        self.failures.append(dict(test=command["name"], reason=safe_text(command["reason"]),
                                  trees=[visible(tree) for tree in command["trees"]], requests=recent))

    def save(self, logs, index):
        # Also retain the last requests if the test process itself failed.
        data = self.failures or [dict(requests=list(self.recent))]
        (logs / f"{index}-trace.json").write_text(json.dumps(data, indent=2))


def publish(directory, logs, index, label):
    folder = Path(directory) / f"{index:03}-{re.sub(r'[^a-zA-Z0-9_.-]+', '-', label).strip('-')}"
    folder.mkdir(parents=True, exist_ok=True)
    for pattern in (f"{index}-heya*.log", f"{index}-worker.log"):
        for source in logs.glob(pattern):
            server_log(source, folder / source.name)
    trace = logs / f"{index}-trace.json"
    if trace.exists():
        (folder / "failures.json").write_bytes(trace.read_bytes())
    (folder / "case.txt").write_text(label + "\n")
