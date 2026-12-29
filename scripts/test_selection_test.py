"""Exercise the local test plan without opening an app."""

from pathlib import Path
import runpy
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from test_selection import LIMIT, select


class Selection(unittest.TestCase):
    def plan(self, changed, source, all_tests=False):
        return select(set(changed), set(source), source.__getitem__, all_tests)

    def test_imports_reexports_dynamic_imports_and_cycles(self):
        source = {
            "api/item.ts": "export const item = 1;",
            "api/barrel/index.ts": 'export { item } from "../item.js";',
            "api/left.ts": 'import "./right"; export {};',
            "api/right.ts": 'import "./left"; void import("./barrel");',
            "tests/Focused.test.ts": 'import { item } from "../api/item";',
            "tests/Other.test.ts": 'import "../api/left";',
            "tests/Unrelated.test.ts": '''// import "../api/item";
const message = 'import "../api/item";';''',
        }
        self.assertEqual(self.plan(["api/item.ts"], source).local,
                         ["tests/Focused.test.ts", "tests/Other.test.ts"])

    def test_app_selectors_rank_after_direct_and_beside_tests(self):
        source = {
            "pages/Albums.tsx": '<Row testID={`save-album-${id}`} />;',
            "pages/Albums.test.tsx": "",
            "pages/Unrelated.test.tsx": "",
            "App.tsx": 'import "./pages/Albums";',
            "tests/Direct.test.tsx": 'import "../pages/Albums";',
            "tests/Edit.test.tsx": 'openSignedIn("../App.tsx"); await app.press("id:save-album-42");',
            "tests/Library.test.tsx": 'open("../App.tsx"); test("sort Albums", () => {});',
            "tests/Unrelated.test.tsx": 'open("../App.tsx");',
        }
        plan = self.plan(["pages/Albums.tsx"], source)
        self.assertEqual(plan.local, ["pages/Albums.test.tsx", "tests/Direct.test.tsx",
                                      "tests/Edit.test.tsx", "tests/Library.test.tsx"])
        self.assertEqual(plan.omitted, ["tests/Unrelated.test.tsx"])

    def test_fixture_entries_and_server_roots_reach_the_app(self):
        source = {
            "pages/Albums.tsx": '<Pane testID="albums-list" />;',
            "App.tsx": 'import "./pages/Albums";',
            "tests/support/Browse.tsx": 'import "../../pages/Albums";',
            "tests/support/music.ts": "export async function openMusic({ file = 'App.tsx' }) {}",
            "tests/OnlyData.test.ts": 'import "./support/music";',
            "tests/Browse.test.tsx": 'open("./support/Browse.tsx");',
            "tests/Album.test.tsx": 'import { openMusic } from "./support/music"; openMusic();'
                                    'app.press("id:albums-list");',
            "tests/server/A.server.test.tsx": 'serverApp("./App.tsx");',
            "tests/server/B.server.test.tsx": 'serverApp({});',
        }
        plan = self.plan(["pages/Albums.tsx"], source)
        self.assertEqual(plan.local, ["tests/Album.test.tsx", "tests/Browse.test.tsx"])
        self.assertEqual(plan.nightly, ["tests/server/A.server.test.tsx", "tests/server/B.server.test.tsx"])

    def test_changed_tests_are_kept_past_the_cap(self):
        changed = {f"tests/{n}.test.tsx": "" for n in range(LIMIT + 2)}
        server = "tests/server/Queue.server.test.tsx"
        source = {**changed, server: "", "tests/Extra.test.tsx": ""}
        plan = self.plan([*changed, server], source)
        self.assertEqual(plan.local, sorted(changed))
        self.assertEqual(plan.nightly, [server])
        self.assertEqual(self.plan(changed, source, True).local, [*sorted(changed), "tests/Extra.test.tsx"])

    def test_shared_changes_and_deleted_files(self):
        source = {
            "theme.ts": "",
            "App.tsx": 'import "./theme";',
            **{f"tests/{name}.test.tsx": 'open("../App.tsx");'
               for name in ("Appearance", "Opening", "Queue", "Menu", "Updates")},
            "tests/Direct.test.tsx": 'import "../deleted";',
        }
        plan = self.plan(["theme.ts"], source)
        self.assertEqual(plan.shared, ["theme.ts"])
        self.assertEqual(plan.local, ["tests/Opening.test.tsx", "tests/Appearance.test.tsx", "tests/Queue.test.tsx"])
        self.assertEqual(plan.omitted, ["tests/Menu.test.tsx", "tests/Updates.test.tsx"])
        plan = self.plan(["deleted.ts", "tests/Removed.test.tsx"], source)
        self.assertEqual(plan.local, ["tests/Direct.test.tsx"])
        self.assertEqual(plan.removed, ["tests/Removed.test.tsx"])

    def test_slow_matches_are_named_and_changed_or_all_still_runs_them(self):
        slow = "tests/ServerMusic.test.tsx"
        source = {"pages/Artist.tsx": "", slow: 'import "../pages/Artist";'}
        plan = self.plan(["pages/Artist.tsx"], source)
        self.assertEqual(plan.local, [])
        self.assertEqual(plan.omitted, [slow])
        self.assertEqual(self.plan([slow], source).local, [slow])
        self.assertEqual(self.plan(["pages/Artist.tsx"], source, True).local, [slow])

    def test_text_types_native_and_harness_checks(self):
        paths = {"api/openapi.d.ts", "i18n/texts/da.json", "ext/heya-native/src/lib.rs",
                 "tests/server/harness/diagnostics.py", "scripts/test_selection.py"}
        harness = "tests/server/harness/test_diagnostics.py"
        source = {harness: "", "tests/Api.test.ts": 'import type { paths } from "../api/openapi";'}
        plan = self.plan(paths, source)
        self.assertEqual(plan.local, [])
        self.assertTrue(plan.texts and plan.native and plan.picker)
        self.assertEqual(plan.harness, [harness])

    def test_git_includes_committed_staged_unstaged_and_untracked_paths(self):
        launcher = runpy.run_path(str(Path(__file__).with_name("test-changed")))
        with tempfile.TemporaryDirectory() as directory:
            repo = Path(directory)

            def git(*args):
                subprocess.run(("git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false",
                                "-c", "user.name=Test", "-c", "user.email=test@example.invalid", *args),
                               cwd=repo, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

            git("init", "-q")
            for name in ("committed.ts", "staged.ts", "unstaged.ts"):
                (repo / name).write_text("old\n", encoding="utf-8")
            git("add", ".")
            git("commit", "-qm", "Base")
            git("update-ref", "refs/remotes/origin/main", "HEAD")
            (repo / "committed.ts").write_text("new\n", encoding="utf-8")
            git("commit", "-qam", "Committed")
            (repo / "staged.ts").write_text("new\n", encoding="utf-8")
            git("add", "staged.ts")
            (repo / "staged.ts").write_text("old\n", encoding="utf-8")
            (repo / "unstaged.ts").unlink()
            (repo / "untracked.ts").write_text("new\n", encoding="utf-8")
            with patch.dict(launcher["changes"].__globals__, ROOT=repo):
                self.assertEqual(launcher["changes"](),
                                 {"committed.ts", "staged.ts", "unstaged.ts", "untracked.ts"})


if __name__ == "__main__":
    unittest.main()
