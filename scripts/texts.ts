// Collects the texts of the client and checks their translations. Run it as scripts/texts.
// @ts-nocheck: Deno runs this file, not Native Shell.
import ts from "npm:typescript@5.9.3";
import { languages } from "../i18n/rules.ts";

const help = `scripts/texts COMMAND
  check [LANGUAGE…]   Name wrong translations and texts that are not wrapped. Wrong ones fail.
  status              Show how much of each language is done.
  sheet LANGUAGE      Print the texts without a translation, with place, hint and plural forms.
                      --all prints every text with its present translation.
                      --count=400 prints the first 400, --from=400 leaves out the first 400.
  add LANGUAGE FILE…  Put the translations of small JSON files into the language, then check it.
  countries FOLDER [LANGUAGE…]
                      Take the names of countries from Unicode CLDR: the unpacked npm package
                      cldr-localenames-full.
  tidy [LANGUAGE…]    Sort the files. Give a changed English text its old translation back.
  accept FILE…        Take the rest of the unwrapped texts in FILE as names or keys.
  open FILE…          List the unwrapped texts in FILE.`;

const folder = "i18n/texts/";
const listFile = "i18n/untranslated.json";
/** `waiting`: files whose texts are not wrapped yet. `accepted`: names and keys that stay. */
const list = JSON.parse(Deno.readTextFileSync(listFile));
const wrappers = new Set(["t", "tx", "plural", "parts", "later"]);

const git = (...args) =>
  new TextDecoder().decode(new Deno.Command("git", { args }).outputSync().stdout)
    .split("\n").filter(Boolean);
const files = [...new Set(git("ls-files", "-co", "--exclude-standard", "*.ts", "*.tsx"))]
  .filter((file) =>
    !/\.test\.|\.d\.ts$|^(tests|fixtures|scripts|ext)\/|^i18n\/(index|rules|choice)\./.test(
      file,
    ) && exists(file)
  ).sort();

function exists(path) {
  try {
    return Deno.statSync(path).isFile;
  } catch {
    return false;
  }
}
const places = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** The text of a literal, of either branch of a condition, or nothing for anything else. */
function literals(node) {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return literals(node.expression);
  if (ts.isConditionalExpression(node)) {
    const [yes, no] = [literals(node.whenTrue), literals(node.whenFalse)];
    return yes && no && [...yes, ...no];
  }
}

/** What an expression says, with "{…}" for its values. */
function spoken(node) {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    return node.head.text + node.templateSpans.map((s) => "{…}" + s.literal.text).join("");
  }
  return "";
}
/** Products, formats and services keep their names in every language. */
const names =
  /^(Heya|Plex|Jellyfin|Subsonic|Trickplay|NFO|ListenBrainz|Last\.fm|MusicBrainz|AcoustID|TMDB|TVDB|TVmaze|OMDb|AniDB|Apple Music|iTunes|Discord|OpenSubtitles|FFmpeg|FFprobe|VideoToolbox|NVIDIA|Intel Quick Sync|AMD AMF|Dolby (Vision|Atmos|Digital|TrueHD)|LRCLIB|SponsorBlock|TheXEM|IMDb|TheTVDB|macOS|Windows|Linux|Fanart\.tv|Deezer|Wikipedia|Spotify|YouTube|Bandcamp)$/;
/** Their arguments are keys: pages keep their English names inside the program. */
const keyed = /^(openSection|openArea|settingsPath|requestText|request)$/;
/** Shadows, gradients, transitions and shader code. */
const styling =
  /^(inset |(linear|radial|conic)-gradient\()|#[0-9a-f]{3,8}\b.*\dpx|\dpx .*(#[0-9a-f]{3,8}\b|\{…\})|^(opacity|transform|box-shadow|background-color)(, [a-z-]+)*$|\bvec[234]f\b/s;
const looksLikeText = (text) =>
  !names.test(text) && !styling.test(text) &&
  /[A-Za-z]{2}/.test(text) &&
  (/^[^A-Za-z]*[A-Z][a-z]+(?![A-Za-z]*[-_/.][a-z])/.test(text) ||
    /[A-Za-z]{2,}[,.…:]? [A-Za-z{]/.test(text) ||
    /^ [a-z]{2,}|[a-z]{2,} $/.test(text) || /^ ?[A-Z][A-Z ]{3,}$/.test(text));
const quietProps = new Set([
  "id",
  "testID",
  "icon",
  "key",
  "role",
  "style",
  "source",
  "autoComplete",
  "autoCapitalize",
  "fontFamily",
  "shortcut",
  "when",
  "closeId",
  "d",
  "boxShadow",
  "Accept",
  "Authorization",
  "page",
  "area",
  "section",
]);

function read(file) {
  const source = Deno.readTextFileSync(file);
  const lines = source.split("\n");
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const found = [], loose = [], faults = [];
  // Other modules have a `later` or `parts` of their own.
  const ours = new Map();
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) || !/(^|\/)i18n$|^\.$/.test(node.moduleSpecifier.text)) {
      continue;
    }
    for (const name of node.importClause?.namedBindings?.elements ?? []) {
      ours.set(name.name.text, (name.propertyName ?? name.name).text);
    }
  }
  const lineOf = (node) => tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  /** "// Translators: …" on the lines above, up to four of them. */
  const comment = (line) => {
    for (let i = line - 2; i >= Math.max(0, line - 6); i--) {
      const start = lines[i].match(/Translators: (.*?)(?:\s*\*\/\}?)?$/);
      if (!start) continue;
      const more = lines.slice(i + 1, line - 1).map((l) => l.match(/^\s*\/\/ (.*)$/)?.[1]);
      return [start[1], ...more.filter(Boolean)].join(" ");
    }
  };
  /** Where a text stands: "label of Button in RunOn". */
  const role = (node) => {
    let part = "";
    for (let up = node.parent; up; up = up.parent) {
      if (!part && ts.isJsxAttribute(up)) {
        part = up.name.getText() + " of " + up.parent.parent.tagName.getText();
      }
      if (!part && ts.isPropertyAssignment(up)) part = up.name.getText();
      if (!part && ts.isJsxElement(up)) part = "text in " + up.openingElement.tagName.getText();
      const name = (ts.isFunctionDeclaration(up) || ts.isVariableDeclaration(up)) && up.name;
      if (name && ts.isIdentifier(name)) return part ? part + ", " + name.text : name.text;
    }
    return part;
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = ours.get(node.expression.text);
      if (wrappers.has(name)) {
        const line = lineOf(node);
        const [first, second] = node.arguments;
        const add = (text, more) =>
          found.push({ text, line, about: role(node), comment: comment(line), ...more });
        const one = first && literals(first);
        const two = second && literals(second);
        if (name === "plural") {
          const many = node.arguments[2] && literals(node.arguments[2]);
          if (two?.length === 1 && many?.length === 1) {
            add(two[0] + " | " + many[0], { plural: true });
          } else faults.push([line, "plural() needs both texts in the code"]);
        } else if (name === "tx") {
          if (one?.length === 1 && two) {
            for (const text of two) add(text + " @ " + one[0], { hint: one[0] });
          } else faults.push([line, "tx() needs its hint and text in the code"]);
        } else if (name === "later" && second) {
          if (one && two?.length === 1) {
            for (const text of one) add(text + " @ " + two[0], { hint: two[0] });
          } else faults.push([line, "later() needs its text and hint in the code"]);
        } else if (one?.some((text) => text.includes(" @ "))) {
          faults.push([line, name + "() would show the hint; use tx(hint, text)"]);
        } else if (one) { for (const text of one) add(text); }
        else faults.push([line, name + "() needs its text in the code; use said() for a table"]);
        node.arguments.forEach((arg) => {
          if (!literals(arg)) visit(arg);
        });
        return;
      }
    }
    if (ts.isCallExpression(node) && keyed.test(node.expression.getText())) {
      node.arguments.forEach((arg) => ts.isStringLiteralLike(arg) || visit(arg));
      return;
    }
    // The log is in English.
    if (ts.isCallExpression(node) && /^console\.\w+$/.test(node.expression.getText())) return;
    if (ts.isJsxAttribute(node) && quietProps.has(node.name.getText())) return;
    if (ts.isPropertyAssignment(node) && quietProps.has(node.name.getText())) return;
    if (ts.isBinaryExpression(node) && /^[!=]==?$/.test(node.operatorToken.getText())) return;
    if (ts.isCaseClause(node)) {
      node.statements.forEach(visit);
      return;
    }
    const text = ts.isJsxText(node) ? node.text.trim().replace(/\s+/g, " ") : spoken(node);
    if (text && (ts.isJsxText(node) ? /[A-Za-z]{2}/.test(text) : looksLikeText(text))) {
      loose.push({ text, line: lineOf(node) });
    }
    node.forEachChild(visit);
  };
  visit(tree);
  return { found, loose, faults };
}

const texts = new Map();
const loose = new Map();
const problems = [];
for (const file of files) {
  const { found, loose: rest, faults } = read(file);
  for (const { text, line, about, comment, hint, plural } of found) {
    const entry = texts.get(text) ?? { places: [], comments: new Set(), hint, plural };
    entry.places.push({ file, line, about });
    if (comment) entry.comments.add(comment);
    texts.set(text, entry);
  }
  for (const [line, text] of faults) problems.push({ file, line, text });
  loose.set(file, rest);
}

const english = (key) => key.split(" @ ")[0];
const readLanguage = (code) => JSON.parse(Deno.readTextFileSync(folder + code + ".json"));
const made = "$made";

/** How alike two texts are, from 0 to 1, by their words. */
/** "DE @ country": from CLDR, not from the code of the client. */
const country = /^[A-Z]{2} @ country$/;
function likeness(a, b) {
  const [x, y] = [a, b].map((s) => s.toLowerCase().match(/\w+/g) ?? []);
  const same = x.filter((w) => y.includes(w)).length;
  return (2 * same) / (x.length + y.length || 1);
}

function compare(code) {
  const own = readLanguage(code);
  const missing = [...texts.keys()].filter((key) => !own[key]);
  const unused = Object.keys(own).filter((key) =>
    key !== made && !texts.has(key) && !country.test(key)
  );
  const changed = [];
  for (const key of unused) {
    const [best] = missing.filter((now) =>
      !!texts.get(now).plural === (typeof own[key] === "object")
    )
      .map((now) => [now, likeness(key, now)]).sort((a, b) => b[1] - a[1]);
    if (best && best[1] >= 0.75 && !changed.some((c) => c.now === best[0])) {
      changed.push({ before: key, now: best[0], text: own[key] });
    }
  }
  const wrong = [];
  const say = (key, text) => wrong.push(`${code}: ${JSON.stringify(key)}: ${text}`);
  for (const [key, value] of Object.entries(own)) {
    const entry = texts.get(key);
    if (!entry) continue;
    if (entry.plural) {
      if (typeof value !== "object") {
        say(key, "needs its plural forms: " + languages[code].forms.join(", "));
        continue;
      }
      const forms = languages[code].forms;
      const wideOne = [0, 21].some((n) => languages[code].plural(n) === "one");
      for (const form of forms) if (!value[form]) say(key, `has no form "${form}"`);
      for (const form of Object.keys(value)) {
        if (!forms.includes(form)) say(key, `has a form "${form}" that this language does not use`);
      }
      const wanted = new Set(places(key));
      for (const [form, text] of Object.entries(value)) {
        const has = new Set(places(text));
        for (const name of has) {
          if (!wanted.has(name)) say(key, `"${form}" has an unknown {${name}}`);
        }
        // A form for exactly one can leave the number out: "one song". In Russian it also counts
        // 21, and in French 0, so there the number has to stay.
        for (const name of wanted) {
          if (!has.has(name) && name !== "n") say(key, `"${form}" lacks {${name}}`);
        }
        if (!has.has("n") && wanted.has("n") && (form !== "one" || wideOne)) {
          say(key, `"${form}" lacks {n}`);
        }
      }
      continue;
    }
    if (typeof value !== "string") {
      say(key, "is one text, without plural forms");
      continue;
    }
    if (places(english(key)).join() !== places(value).join()) {
      say(key, "has other places for values: " + JSON.stringify(value));
    }
    if (value.trim() !== value && english(key).trim() === english(key)) {
      say(key, "has a space at an end");
    }
    if (value.includes(" @ ")) say(key, "contains the hint");
  }
  return { own, missing, unused, changed, wrong };
}

function unwrapped() {
  const out = [];
  for (const [file, rest] of loose) {
    if (list.waiting.includes(file)) continue;
    const known = new Set(list.accepted[file] ?? []);
    for (const { text, line } of rest) if (!known.has(text)) out.push({ file, line, text });
  }
  return out;
}

const github = Deno.env.get("GITHUB_ACTIONS") === "true";
const escape = (text) => text.replace(/%/g, "%25").replace(/\r?\n/g, "%0A");
const report = (level, { file, line, text }) =>
  console.log(
    github ? `::${level} file=${file},line=${line}::${escape(text)}` : `${file}:${line}: ${text}`,
  );
const saveList = () => {
  const sorted = Object.entries(list.accepted).filter(([file, all]) => all.length && exists(file))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  list.waiting = list.waiting.filter(exists).sort();
  list.accepted = Object.fromEntries(sorted);
  Deno.writeTextFileSync(listFile, JSON.stringify(list, null, 2) + "\n");
};

/** Saves a language in the order of its English texts. */
function write(code, { [made]: by, ...rest }) {
  const sorted = Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1));
  const file = { ...(by ? { [made]: by } : {}), ...Object.fromEntries(sorted) };
  Deno.writeTextFileSync(folder + code + ".json", JSON.stringify(file, null, 2) + "\n");
  return sorted;
}

const [command, ...args] = Deno.args;
const all = Object.keys(languages);
const chosen = args.filter((a) => all.includes(a));
const codes = chosen.length ? chosen : all;

if (command === "check") {
  let failed = false;
  for (const problem of problems) {
    report("error", problem);
    failed = true;
  }
  // A new text is a warning until every file is done.
  const rest = unwrapped();
  for (const { file, line, text } of chosen.length ? [] : rest) {
    report(list.waiting.length ? "warning" : "error", {
      file,
      line,
      text: `Not wrapped in t(): ${JSON.stringify(text)}`,
    });
  }
  if (!list.waiting.length && rest.length && !chosen.length) failed = true;
  for (const code of codes) {
    const { missing, unused, changed, wrong, own } = compare(code);
    for (const text of wrong) report("error", { file: folder + code + ".json", line: 1, text });
    if (wrong.length) failed = true;
    if (!chosen.length && !Object.keys(own).length) continue;
    for (const { before, now, text } of changed) {
      console.log(
        `${code}: changed: ${JSON.stringify(before)} is now ${JSON.stringify(now)}; it was ${
          JSON.stringify(text)
        }`,
      );
    }
    console.log(
      `${code}: ${missing.length} missing, ${unused.length} unused, ${changed.length} changed, ${wrong.length} wrong`,
    );
  }
  console.log(`${texts.size} texts; ${list.waiting.length} files are not wrapped yet`);
  if (failed) Deno.exit(1);
} else if (command === "status") {
  for (const code of all) {
    const done = texts.size - compare(code).missing.length;
    console.log(code.padEnd(8), `${done} of ${texts.size}`, languages[code].name);
  }
  console.log(`${list.waiting.length} files are not wrapped yet`);
} else if (command === "sheet" && chosen.length === 1) {
  const { own, changed } = compare(chosen[0]);
  const out = [];
  for (const [key, entry] of texts) {
    if (own[key] && !args.includes("--all")) continue;
    out.push({
      key,
      ...(own[key] ? { now: own[key] } : {}),
      ...(entry.plural ? { forms: languages[chosen[0]].forms } : {}),
      ...(entry.comments.size ? { comment: [...entry.comments].join(" ") } : {}),
      ...(changed.find((c) => c.now === key)
        ? { before: changed.find((c) => c.now === key).text }
        : {}),
      places: entry.places.slice(0, 3).map((p) => `${p.file}:${p.line} (${p.about})`),
    });
  }
  const option = (name) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split("=")[1]);
  const from = option("from") || 0;
  for (const line of out.slice(from, from + (option("count") || out.length))) {
    console.log(JSON.stringify(line));
  }
  console.error(`${out.length} texts in all`);
} else if (command === "add" && chosen.length === 1) {
  const [code] = chosen;
  const file = readLanguage(code);
  for (const name of args.filter((a) => a !== code)) {
    for (const [key, text] of Object.entries(JSON.parse(Deno.readTextFileSync(name)))) {
      if (texts.has(key)) file[key] = text;
      else console.log(`${name}: this text does not exist: ${JSON.stringify(key)}`);
    }
  }
  write(code, file);
  const { missing, wrong } = compare(code);
  for (const text of wrong) console.log(text);
  console.log(`${code}: ${missing.length} missing, ${wrong.length} wrong`);
  if (wrong.length) Deno.exit(1);
} else if (command === "countries" && args.length) {
  const folder = args.find((a) => !all.includes(a));
  for (const code of codes) {
    // CLDR's "pt" is the Portuguese of Brazil.
    const tag = code === "pt-BR" ? "pt" : code;
    const file = JSON.parse(Deno.readTextFileSync(`${folder}/main/${tag}/territories.json`));
    const names = file.main[tag].localeDisplayNames.territories;
    const own = readLanguage(code);
    for (const key of Object.keys(names).filter((k) => /^[A-Z]{2}$/.test(k))) {
      // The short names of these leave out "Special Administrative Region" and the like.
      const short = ["HK", "MO", "PS", "MM"].includes(key) && names[key + "-alt-short"];
      own[key + " @ country"] = short || names[key];
    }
    write(code, own);
  }
} else if (command === "tidy") {
  for (const code of codes) {
    const { own, unused, changed } = compare(code);
    for (const { now, text } of changed) own[now] = text;
    for (const key of unused) delete own[key];
    const sorted = write(code, own);
    console.log(
      `${code}: ${sorted.length} texts, ${changed.length} moved to a changed text, ${unused.length} old ones removed`,
    );
  }
} else if (command === "accept" && args.length) {
  for (const file of args) {
    list.accepted[file] = [...new Set((loose.get(file) ?? []).map((l) => l.text))].sort();
    list.waiting = list.waiting.filter((f) => f !== file);
  }
  saveList();
} else if (command === "open" && args.length) {
  for (const file of args) {
    for (const { text, line } of loose.get(file) ?? []) report("notice", { file, line, text });
  }
} else {
  console.log(help);
  Deno.exit(command ? 1 : 0);
}
