"""The nightly report must never include raw client or server data."""
import json
from pathlib import Path
import tempfile
import unittest

from diagnostics import Trace, publish


class FailureReport(unittest.TestCase):
    def test_only_the_failed_run_is_published_without_credentials(self):
        trace = Trace()
        for i in range(120):
            trace.start("GET", f"/v1/browse?offset={i}&token=do-not-publish", "app")(200)
        trace.start("POST", "/v1/profile/queue/ops", "app")(409)
        tree = [{"type": "view", "frame": {"x": 1}, "testID": "active", "children": [
            {"type": "input", "frame": {}, "value": "do-not-publish"},
            {"type": "view", "hidden": True, "testID": "do-not-publish"},
        ]}]
        trace.capture(dict(name="Undo", reason="Undo not visible", trees=[tree]))
        trace.start("GET", "/v1/profile/changes", "app")(200)
        with tempfile.TemporaryDirectory() as tmp:
            logs = Path(tmp)
            (logs / "1-heya.log").write_text("do-not-publish")
            (logs / "2-nsh.log").write_text("do-not-publish")
            (logs / "2-heya.log").write_text(json.dumps({
                "level": "INFO", "fields": {"message": "started", "authorization": "do-not-publish"},
            }) + "\n" + json.dumps({"fields": {"message": "Bearer do-not-publish"}}))
            trace.save(logs, 2)
            publish(logs / "output", logs, 2, "Queue")
            report = logs / "output/002-Queue"
            self.assertEqual({p.name for p in report.iterdir()}, {"failures.json", "case.txt", "2-heya.log"})
            for file in report.iterdir():
                self.assertNotIn("do-not-publish", file.read_text())
            self.assertIn("started", (report / "2-heya.log").read_text())
            failure, = json.loads((report / "failures.json").read_text())
            self.assertEqual(failure["trees"][0][0]["id"], "active")
            self.assertEqual(len(failure["requests"]), 100)
            self.assertEqual(failure["requests"][-1]["status"], 409)
            self.assertGreaterEqual(failure["requests"][-1]["elapsed_ms"], 0)
