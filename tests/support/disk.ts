/** A stand-in cache directory, as a desktop host gives the app. Bytes cross the stub as plain
 * number lists. */
export type Disk = Map<string, number[]>;
export const cacheDir = "/caches/media.heya.client";

export function disk(files: Disk) {
  const missing = (): never => {
    throw new Error("ENOENT");
  };
  const children = (dir: string) => [
    ...new Set(
      [...files.keys()].filter((p) => p.startsWith(dir + "/")).map((p) =>
        p.slice(dir.length + 1).split("/")[0]
      ),
    ),
  ];
  return {
    "default.mkdir": () => undefined,
    "default.readdir": children,
    "default.readFile": (path: string) => files.get(path) ?? missing(),
    "default.writeFile": (path: string, data: Record<string, number>) =>
      void files.set(path, Object.values(data)),
    "default.rename": (from: string, to: string) => {
      files.set(to, files.get(from) ?? missing());
      files.delete(from);
    },
    "default.stat": (path: string) => ({
      size: (files.get(path) ?? missing()).length,
      mtimeMs: Date.now(),
    }),
    "default.unlink": (path: string) => void files.delete(path),
    "default.rmdir": () => undefined,
  };
}
