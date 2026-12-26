import { Storage } from "nsh";
import { t } from "../i18n";
import type { AudioCorrection, AudioCorrectionFilter } from "heya-native";

const repository = "jaakkopasanen/AutoEq";
const head = `https://api.github.com/repos/${repository}/git/ref/heads/master`;
const raw = `https://raw.githubusercontent.com/${repository}`;
const indexKey = "heya.autoeq.index.v1";
const profileKey = "heya.autoeq.downloads.v1";
const day = 86_400_000;
const indexLimit = 4 * 1024 * 1024;
const revisionPattern = /^[a-f0-9]{40}$/i;

export const autoEqLicense = `https://github.com/${repository}/blob/master/LICENSE`;

export interface AutoEqResult {
  revision: string;
  path: string;
  name: string;
  measurement: string;
  rig: string;
  target: string;
}

export interface HeadphoneCorrection {
  name: string;
  target: string;
  measurement: string;
  profile: AudioCorrection;
  enabled: boolean;
}

interface Index {
  revision: string;
  checkedAt: number;
  markdown: string;
}

const finite = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

export function validCorrection(profile?: AudioCorrection | null): profile is AudioCorrection {
  return !!profile && finite(profile.preampDb, -60, 12) && Array.isArray(profile.filters) &&
    profile.filters.length >= 1 && profile.filters.length <= 20 &&
    profile.filters.every((f) =>
      !!f && ["PK", "LSC", "HSC"].includes(f.kind) &&
      finite(f.frequency, 10, 24000) && finite(f.gainDb, -30, 30) && finite(f.q, 0.1, 30)
    );
}

function parseParametricEq(source: string): AudioCorrection {
  const filters: AudioCorrectionFilter[] = [];
  const ordinals = new Set<number>();
  let preampDb: number | undefined;
  const number = "([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)";
  const preamp = new RegExp(`^Preamp:\\s*${number}\\s+dB$`, "i");
  const filter = new RegExp(
    `^Filter\\s+(\\d+):\\s*(ON|OFF)\\s+(PK|LSC|HSC)\\s+Fc\\s+${number}\\s+Hz\\s+Gain\\s+${number}\\s+dB\\s+Q\\s+${number}$`,
    "i",
  );
  const invalid = () => Error(t("This AutoEQ result has unsupported parametric filters."));
  for (const rawLine of source.replace(/^\ufeff/, "").split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    if (!line || line.startsWith(";")) continue;
    const gain = preamp.exec(line);
    if (gain) {
      if (preampDb !== undefined) throw invalid();
      preampDb = Number(gain[1]);
      continue;
    }
    const match = filter.exec(line);
    if (!match) throw invalid();
    const ordinal = Number(match[1]);
    if (
      !Number.isSafeInteger(ordinal) || ordinal < 1 || ordinals.has(ordinal) || ordinals.size >= 20
    ) {
      throw invalid();
    }
    ordinals.add(ordinal);
    if (match[2].toUpperCase() === "ON") {
      filters.push({
        kind: match[3].toUpperCase(),
        frequency: Number(match[4]),
        gainDb: Number(match[5]),
        q: Number(match[6]),
      });
    }
  }
  const profile = { preampDb: preampDb ?? NaN, filters };
  if (!validCorrection(profile)) throw invalid();
  return profile;
}

function pathParts(path: string): string[] | null {
  if (path.length > 2048 || path.includes("\\")) return null;
  try {
    const parts = path.split("/").map(decodeURIComponent);
    if (
      parts.length < 3 || parts.length > 6 ||
      parts.some((part) =>
        !part || part.length > 512 || part === "." || part === ".." ||
        /[\x00-\x1f\x7f/\\]/.test(part)
      )
    ) return null;
    return parts;
  } catch {
    return null;
  }
}

// AutoEQ documents its published targets in dbtools/db.ipynb. Keep unknown rigs
// selectable by their source instead of guessing an unpublished target.
function targetName(folder: string, measurement: string, rig: string) {
  if (folder.startsWith("harman_")) return folder.replaceAll("_", " ");
  const overEar = rig.endsWith("over-ear");
  const inEar = rig.endsWith("in-ear");
  const harman = "Harman over-ear 2018";
  const autoEq = "AutoEQ in-ear";
  if (
    rig.includes("Bruel & Kjaer 5128") || rig.includes("Bruel & Kjaer 4620") ||
    (measurement === "HypetheSonics" && !inEar)
  ) {
    return inEar ? "JM-1 with Harman treble" : "LMG 5128 0.6";
  }
  if (rig.includes("HMS II.3") || ["Innerfidelity", "Headphone.com Legacy"].includes(measurement)) {
    return `HMS II.3 ${overEar ? harman : autoEq}`;
  }
  if (rig.includes("EARS + 711")) return `EARS + 711 ${harman}`;
  if (measurement === "HypetheSonics" && rig.includes("GRAS RA0045")) return harman;
  if (overEar) return harman;
  if (inEar || rig.endsWith("earbud")) {
    return ["Regan Cipher", "Super Review"].includes(measurement) && !inEar ? harman : autoEq;
  }
  return "Published target";
}

function results(index: Index, query: string) {
  const key = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const needle = key(query);
  const matches: AutoEqResult[] = [];
  if (needle.length < 2) return matches;
  for (const line of index.markdown.split("\n")) {
    const link = /^- \[(.+?)\]\(\.\/(.+)\)(?: by [^\r\n]+)?\r?$/.exec(line);
    if (!link || !key(link[1]).includes(needle)) continue;
    // The last paren before the attribution closes the Markdown link.
    const path = link[2].split(") by ", 1)[0];
    const parts = pathParts(path);
    if (!parts) continue;
    const [measurement, folder] = parts;
    const rig = parts.slice(1, -1).join(" / ");
    matches.push({
      revision: index.revision,
      path,
      name: link[1],
      measurement,
      rig,
      target: targetName(folder, measurement, rig),
    });
  }
  return matches;
}

async function text(url: string, limit: number) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 12_000);
  try {
    const response = await fetch(url, {
      signal: abort.signal,
      redirect: "error",
      credentials: "omit",
    });
    if (!response.ok || !response.body) throw Error(t("AutoEQ is unavailable."));
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let received = 0;
    let output = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) return output + decoder.decode();
      received += value.byteLength;
      if (received > limit) {
        abort.abort();
        throw Error(t("The AutoEQ download is too large."));
      }
      output += decoder.decode(value, { stream: true });
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function readJson(key: string) {
  try {
    return JSON.parse((await Storage.getItem(key)) ?? "null");
  } catch {
    return null;
  }
}

let memoryIndex: Index | null = null;
let refresh: Promise<Index> | undefined;
let retryAt = 0;

async function cachedIndex() {
  if (memoryIndex) return memoryIndex;
  const saved = await readJson(indexKey);
  if (
    saved && typeof saved.revision === "string" && revisionPattern.test(saved.revision) &&
    finite(saved.checkedAt, 0, Date.now()) && typeof saved.markdown === "string" &&
    saved.markdown.length <= indexLimit && saved.markdown.includes("- [")
  ) memoryIndex ??= saved;
  return memoryIndex;
}

async function refreshIndex(old: Index | null): Promise<Index> {
  const now = Date.now();
  try {
    const sha = JSON.parse(await text(head, 64 * 1024)).object?.sha;
    if (typeof sha !== "string" || !revisionPattern.test(sha)) {
      throw Error("Invalid AutoEQ revision.");
    }
    const markdown = old?.revision === sha
      ? old.markdown
      : await text(`${raw}/${sha}/results/INDEX.md`, indexLimit);
    if (!markdown.includes("- [")) throw Error("Invalid AutoEQ index.");
    memoryIndex = { revision: sha, checkedAt: now, markdown };
    void Storage.setItem(indexKey, JSON.stringify(memoryIndex)).catch(() => {});
    return memoryIndex;
  } catch {
    retryAt = now + 60_000;
    if (old) return old;
    throw Error(t("AutoEQ is unavailable. Connect to the internet and try again."));
  }
}

export async function searchAutoEq(query: string) {
  const old = await cachedIndex();
  const stale = !!old && Date.now() - old.checkedAt >= day;
  if (!old || (stale && Date.now() >= retryAt)) {
    refresh ??= refreshIndex(old).finally(() => {
      refresh = undefined;
    });
    if (!old) return { matches: results(await refresh, query), cached: false };
    void refresh.catch(() => {});
  }
  return { matches: results(old, query), cached: stale };
}

export async function loadAutoEq(result: AutoEqResult): Promise<HeadphoneCorrection> {
  const parts = pathParts(result.path);
  if (!parts || !revisionPattern.test(result.revision)) throw Error("Invalid AutoEQ source.");
  const filename = encodeURIComponent(`${parts[parts.length - 1]} ParametricEQ.txt`);
  const path = parts.map(encodeURIComponent).join("/");
  const url = `${raw}/${result.revision}/results/${path}/${filename}`;
  const saved = await readJson(profileKey);
  const entries = Array.isArray(saved) ? saved : [];
  let profile = entries.find((entry) => entry?.url === url)?.profile;
  if (!validCorrection(profile)) {
    let source: string;
    try {
      source = await text(url, 64 * 1024);
    } catch {
      throw Error(t("This AutoEQ profile could not download. Try again when online."));
    }
    profile = parseParametricEq(source);
    const next = [{ url, profile }, ...entries.filter((entry) => entry?.url !== url).slice(0, 23)];
    void Storage.setItem(profileKey, JSON.stringify(next)).catch(() => {});
  }
  return {
    name: result.name,
    target: result.target,
    measurement: result.measurement,
    profile,
    enabled: true,
  };
}
