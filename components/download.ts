import { t } from "../i18n";
import { exists, writeFile } from "fs/promises";
import { homedir } from "os";

/** Writes a new file in Downloads and returns its name. It fails in a browser, which has no such folder. */
export async function saveDownload(base: string, extension: string, data: string | Uint8Array) {
  const folder = t("{homedir}/Downloads/", { homedir: homedir() });
  let name = base + extension;
  for (let n = 2; await exists(folder + name); n++) name = base + " " + n + extension;
  await writeFile(folder + name, data);
  return name;
}
