import { expect, test } from "nsh/test";
import { exposed, localOnly } from "./client";

test("an address for this computer alone is told from one for other devices", () => {
  for (
    const address of [
      "http://127.0.0.1:3070",
      "http://127.8.0.1",
      "http://localhost:3070/",
      "https://heya.localhost",
      "http://[::1]:3070",
      "::1",
      "LOCALHOST:3070",
    ]
  ) expect([address, localOnly(address)]).toEqual([address, true]);
  for (
    const address of [
      "http://192.168.1.20:3070",
      "https://heya.example.com",
      "http://127.example.com",
      "http://localhost.example.com",
      "http://[fd00::1]:3070",
      "",
    ]
  ) expect([address, localOnly(address)]).toEqual([address, false]);
  expect(exposed("http://192.168.1.20:3070")).toBe(true);
  expect(exposed("https://heya.example.com")).toBe(false);
  expect(exposed("127.0.0.1:3070")).toBe(false);
});
