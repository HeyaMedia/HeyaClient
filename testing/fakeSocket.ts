/** Answers with every line so far. */
export const socketLines = "http://socket.test/lines";

let open: FakeSocket | undefined;
let read = 0;
let reading = false;
class FakeSocket {
  readyState = 1;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    open = this;
    setTimeout(() => this.say(JSON.stringify({ type: "resync", reason: "connected" })), 20);
  }
  say(data: string) {
    if (this.readyState === 1) this.onmessage?.({ data });
  }
  /** What the app says goes to the test as a request. */
  send(data: string) {
    void fetch(socketLines, { method: "POST", body: data });
  }
  close() {
    this.readyState = 3;
  }
}
Object.assign(globalThis, { WebSocket: FakeSocket });
setInterval(async () => {
  if (reading) return;
  reading = true;
  const lines = (await (await fetch(socketLines)).text()).split("\n").filter(Boolean);
  reading = false;
  for (const line of lines.slice(read)) {
    read++;
    if (line === "close") open?.onclose?.();
    else open?.say(line);
  }
}, 500);
