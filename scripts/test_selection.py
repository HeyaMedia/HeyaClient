"""Find Native Shell tests that can reach changed files."""

from collections import deque
from dataclasses import dataclass
import posixpath
from pathlib import PurePosixPath
import re

LIMIT = 4
# These files took more than a minute each. Keep them when edited or with --all.
SLOW = {"tests/Admin.test.tsx", "tests/ServerMusic.test.tsx"}
SHARED = {"App.tsx", "store.ts", "theme.ts", "api/client.ts", "nsh.json", "nsh.lock"}
SMOKE = ("tests/Opening.test.tsx", "tests/Appearance.test.tsx", "tests/Queue.test.tsx")
API_TYPES = "api/openapi.d.ts"
TS = (".ts", ".tsx", ".js", ".jsx", ".mts", ".cts")
TEST = re.compile(r"\.test\.tsx?$")
SERVER = re.compile(r"\.server\.test\.tsx?$")
# Hide comments and keep string values out of the syntax patterns below.
LITERAL = re.compile(
    r'''//[^\n]*|/\*[\s\S]*?\*/|("(?:\\[\s\S]|[^"\\\r\n])*"|'''
    r'''\x27(?:\\[\s\S]|[^\x27\\\r\n])*\x27|`(?:\\[\s\S]|[^`\\])*`)'''
)
STRING = r"§(\d+)§"
IMPORT = re.compile(
    r"\bimport\s*(?:\(\s*)?" + STRING
    + r"|\b(?:import|export)\s+[\w\s${}*,]+?\s+from\s*" + STRING
    + r"|\bimport\s+\w+\s*=\s*require\(\s*" + STRING
)
# NSH resolves opens relative to the test entry. serverApp instead uses paths
# relative to the client directory, and the fixture wrappers have defaults.
OPEN = re.compile(r"\b(open\w*|launch|serverApp)\s*\(\s*(?:\{\s*file\s*:\s*)?" + STRING)
MARKER = re.compile(r"\b(?:testID|testId|id|path|route)\s*[:=]\s*(?:\{\s*)?" + STRING)
AREA = re.compile(r"\bopenArea\s*\(\s*\w+\s*,\s*" + STRING)
TITLE = re.compile(r"\b(?:test(?:\.skip)?|serverTest|isolatedServerTest)\s*\(\s*" + STRING)


def syntax(source):
    strings = []

    def hide(match):
        if match[1] is None:
            return " "
        strings.append(match[1][1:-1])
        return f"§{len(strings) - 1}§"

    return LITERAL.sub(hide, source), strings


def resolve(path, spec, files):
    if not spec.startswith("."):
        return None
    dest = posixpath.normpath(posixpath.join(posixpath.dirname(path), spec))
    stem, suffix = posixpath.splitext(dest)
    choices = [dest]
    if suffix in (".js", ".jsx", ".mjs", ".cjs"):
        choices.extend(stem + ext for ext in (".ts", ".tsx", ".mts", ".cts"))
    choices.extend(dest + ext for ext in TS + (".d.ts", ".json"))
    choices.extend(dest + "/index" + ext for ext in TS)
    return next((candidate for candidate in choices if candidate in files), None)


def dependencies(path, code, strings, files):
    specs = [strings[int(next(group for group in match.groups() if group is not None))]
             for match in IMPORT.finditer(code)]
    edges = {resolve(path, spec, files) for spec in specs} - {None}
    if path.startswith(("tests/", "fixtures/")) or TEST.search(path):
        for name, index in OPEN.findall(code):
            spec = strings[int(index)]
            if spec.endswith(TS):
                owner = "" if name == "serverApp" else path
                if opened := resolve(owner, spec, files):
                    edges.add(opened)
        calls = re.sub(r"\bfunction\s+(?:openMusic|serverApp)\b", "", code)
        default_app = (re.search(r"\bserverApp\s*\(\s*(?:\{|\))", calls)
                       or re.search(r"\bopenMusic\s*\((?!\s*\{\s*file\s*:)", calls))
        if default_app and "App.tsx" in files:
            edges.add("App.tsx")
    return edges


def distances(path, graph, through_app=True):
    seen = {path: 0}
    todo = deque([path])
    while todo:
        current = todo.popleft()
        if current == "App.tsx" and not through_app:
            continue
        for other in graph.get(current, ()):
            if other not in seen:
                seen[other] = seen[current] + 1
                todo.append(other)
    return seen


def words(value):
    value = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", value)
    return " ".join(re.findall(r"[a-z0-9]+", value.lower()))


def marker(value):
    return value.split("${", 1)[0].rstrip("-/_ ").casefold()


@dataclass
class Source:
    code: str
    strings: list

    def values(self, pattern):
        return [self.strings[int(index)] for index in pattern.findall(self.code)]

    def selectors(self):
        ids = {marker(value[3:]) for value in self.strings if value.startswith("id:")}
        ids.update(marker(value) for value in self.strings if value.startswith("/"))
        areas = {words(value) for value in self.values(AREA)}
        titles = [words(value) for value in self.values(TITLE)]
        return ids - {""}, areas - {""}, titles

    def markers(self):
        values = self.values(MARKER) + [value for value in self.strings if value.startswith("/")]
        ids = {marker(value) for value in values if len(marker(value)) >= 3}
        prefixes = {value.split("${", 1)[0].casefold() for value in values if "${" in value}
        labels = {words(value) for value in self.strings if 3 <= len(value) <= 64}
        return ids, {value for value in prefixes if len(value) >= 4}, labels


@dataclass
class Plan:
    local: list
    nightly: list
    omitted: list
    other_nightly: list
    removed: list
    shared: list
    native: bool
    texts: bool
    picker: bool
    harness: list
    local_total: int
    nightly_total: int


def rank(test, path, source, selectors, reachable, focused):
    if path == test:
        return (0, 0, 0, 0)
    name = words(TEST.sub("", PurePosixPath(test).name).removesuffix(".server"))
    kind = words(PurePosixPath(path).stem)
    beside = name == kind and PurePosixPath(test).parent == PurePosixPath(path).parent
    if path != "App.tsx" and (reachable.get(path) == 1 or beside):
        return (1, 0, 0, 0)
    if path not in reachable:
        return None
    if path in SHARED or path.startswith("i18n/"):
        index = SMOKE.index(test) if test in SMOKE else len(SMOKE)
        return (5, index, 0, reachable[path])
    ids, areas, titles = selectors
    app_ids, prefixes, labels = source.markers()
    same_ids = sum(value in app_ids or any(value.startswith(prefix) for prefix in prefixes) for value in ids)
    same_areas = len(areas & (labels | {kind}))
    names = sum(f" {kind} " in f" {text} " for text in [name, *titles]) if kind else 0
    if same_ids or same_areas or names:
        return (2, -same_ids, -same_areas, -names)
    if path in focused:
        return (3, focused[path], 0, 0)
    return (4, reachable[path], 0, 0)


def select(paths, files, read, all_tests=False):
    # Keep deleted paths as graph leaves. An import can still point at one.
    candidates = files | paths
    sources = {path: Source(*syntax(read(path))) for path in files
               if path.endswith(TS) and path not in (API_TYPES, "ext/heya-presets/presets.ts")
               and not path.startswith("api/vendor/")}
    graph = {path: dependencies(path, source.code, source.strings, candidates)
             for path, source in sources.items()}
    tests = sorted(path for path in sources if TEST.search(path))
    local = [path for path in tests if not SERVER.search(path) and not path.startswith("tests/server/")]
    nightly = sorted(set(tests) - set(local))
    shared = sorted(paths & SHARED)
    changes = paths - {API_TYPES}
    if paths & {"nsh.json", "nsh.lock"} and "App.tsx" in files:
        changes.add("App.tsx")
    if any(path.startswith("i18n/") for path in paths) and "i18n/index.ts" in files:
        changes.add("i18n/index.ts")
    # Most changed paths cannot be inputs to a TS test at all.
    inputs = changes & (set().union(*graph.values()) | set(tests) | set(sources))
    empty = Source("", [])
    scores = {}
    for test in tests:
        reachable = distances(test, graph)
        focused = distances(test, graph, through_app=False)
        selectors = sources[test].selectors()
        matches = [score for path in inputs if path == test or not TEST.search(path)
                   if (score := rank(test, path, sources.get(path, empty), selectors,
                                     reachable, focused)) is not None]
        if matches:
            scores[test] = min(matches)
    if shared:
        for index, test in enumerate(SMOKE):
            if test in local:
                scores.setdefault(test, (5, index, 0, 0))

    def matches(suite):
        return sorted((path for path in suite if path in scores), key=lambda path: (scores[path], path))

    ranked = matches(local)
    if all_tests:
        picked = ranked + sorted(set(local) - set(ranked))
    else:
        changed = [test for test in ranked if test in paths]
        eligible = [test for test in ranked if test not in paths and test not in SLOW]
        focused = [test for test in eligible if scores[test][0] <= 3]
        rest = [test for test in eligible if scores[test][0] > 3]
        # Prefer actual page matches. For a shared change, fill any spare
        # slots with smoke tests. For an unnamed page match, take one sample.
        smoke = [test for test in SMOKE if test in rest] if shared else []
        picked = changed + (focused + smoke or rest[:1])[:max(0, LIMIT - len(changed))]
    nightly_ranked = matches(nightly)
    nightly_changed = [test for test in nightly_ranked if test in paths]
    nightly_picked = (nightly_ranked if all_tests else nightly_changed +
                      [test for test in nightly_ranked if test not in paths][:max(0, LIMIT - len(nightly_changed))])
    harness = sorted(path for path in files if path.startswith("tests/server/harness/test_")
                     and path.endswith(".py")) if any(path.startswith("tests/server/harness/")
                                                      for path in paths) or all_tests else []
    # The source contains the English text inventory as well as locale files.
    texts = any(path.startswith(("i18n/", "scripts/texts")) or
                (path in sources and not TEST.search(path) and not path.startswith(("tests/", "fixtures/", "scripts/")))
                for path in paths)
    return Plan(picked, nightly_picked, sorted(set(ranked) - set(picked)),
                sorted(set(nightly_ranked) - set(nightly_picked)),
                sorted(path for path in paths - files if TEST.search(path)), shared,
                any(path.startswith(("ext/heya-native/", "ext/heya-presets/"))
                    and path.endswith((".rs", ".c", ".h", "/Cargo.toml", "/Cargo.lock")) for path in paths)
                or all_tests,
                texts or all_tests,
                bool(paths & {"scripts/test-changed", "scripts/test_selection.py", "scripts/test_selection_test.py"})
                or all_tests,
                harness, len(local), len(nightly))
