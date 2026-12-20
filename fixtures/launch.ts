import { open as launch } from "nsh/test";
export { test, expect } from "nsh/test";

/** Opt into bundled media for tests that exercise the sample catalog. */
export function open(file: string, options: Parameters<typeof launch>[1] = {}) {
  return launch(file, { ...options, storage: { "heya.mode": "fixtures", ...options?.storage } });
}
