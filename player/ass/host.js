// The web page's native component for styled (ASS) subtitles: libass in a worker, drawing on a
// canvas over the video's picture. `nsh.json` `web.host` names this file. NSH copies it as it is,
// so it imports nothing; the app passes the renderer's asset URLs as props. Native apps never
// create the component, and headless tests only register it.

export function createHost(player) {
  player.registerComponent("heya.ass-subtitles", (ctx) => layer(player, ctx));
  return {
    call(name) {
      throw new Error(`no host function ${name}`);
    },
  };
}

let library;

/** The package's client script, loaded once, on the first styled subtitle. */
function load(url) {
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = () => resolve(window.SubtitlesOctopus);
    script.onerror = () => {
      library = undefined;
      script.remove();
      reject(new Error("the subtitle renderer did not load"));
    };
    document.head.append(script);
  });
  return library;
}

/** The server answers 408 while it still extracts from a large file, so ask again. */
async function read(url, signal) {
  for (let attempt = 1;; attempt++) {
    const response = await fetch(url, { signal, redirect: "error" });
    if (response.ok) return response;
    if ((response.status !== 408 && response.status !== 429) || attempt >= 4) {
      throw new Error(`subtitle request failed: ${response.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

function layer(player, ctx) {
  const element = document.createElement("div");
  element.style.cssText = "position:relative;overflow:hidden;pointer-events:none";
  element.setAttribute("aria-hidden", "true");
  const props = {};
  let renderer;
  let scheduled = false;
  let started = "";

  const absolute = (url) => new URL(player.asset(url), location.href).href;

  function stop() {
    const old = renderer;
    renderer = undefined;
    started = "";
    if (!old) return;
    old.abort.abort();
    clearTimeout(old.timer);
    try {
      old.octopus?.dispose();
    } catch (error) {
      console.warn("subtitle renderer:", error);
    }
    if (old.worker) URL.revokeObjectURL(old.worker);
    old.canvas?.remove();
  }

  function fail(current, error) {
    if (renderer !== current) return;
    console.warn("Styled subtitles are unavailable:", error);
    const src = props.src;
    stop();
    started = src; // Do not retry the same track on the next prop.
    ctx.emit("failed", { src });
  }

  /** The video is fitted into the box (`object-fit: contain`): draw on the picture only. */
  function fit() {
    const canvas = renderer?.canvas;
    const boxWidth = element.clientWidth;
    const boxHeight = element.clientHeight;
    if (!canvas || !boxWidth || !boxHeight) return;
    const aspect = props.videoWidth > 0 && props.videoHeight > 0
      ? props.videoWidth / props.videoHeight
      : 16 / 9;
    const width = Math.min(boxWidth, boxHeight * aspect);
    const height = width / aspect;
    canvas.style.left = `${(boxWidth - width) / 2}px`;
    canvas.style.top = `${(boxHeight - height) / 2}px`;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    if (!renderer.octopus) return;
    const scale = Math.min(window.devicePixelRatio || 1, 1440 / height);
    renderer.octopus.resize(Math.round(width * scale), Math.round(height * scale));
  }

  const observer = new ResizeObserver(fit);
  observer.observe(element);

  function sync(name) {
    const octopus = renderer?.octopus;
    if (!octopus) return;
    if (name === undefined || name === "rate") octopus.setRate(props.rate || 1);
    if (name === undefined || name === "playing") {
      octopus.setIsPaused(!props.playing, props.time || 0);
    }
    if (name === undefined || name === "time") octopus.setCurrentTime(props.time || 0);
  }

  async function start() {
    scheduled = false;
    const { src, fonts, engine } = props;
    if (!src || !engine || src === started) return;
    stop();
    started = src;
    const current = renderer = { abort: new AbortController() };
    try {
      if (typeof WebAssembly !== "object" || typeof Worker !== "function") {
        throw new Error("the browser has no WebAssembly workers");
      }
      const signal = current.abort.signal;
      const listFonts = async () => {
        if (!fonts) return [];
        try {
          const list = await (await read(fonts, signal)).json();
          return list.map((font) => new URL(font.url, fonts).href);
        } catch (error) {
          // The fallback font still draws the text with its styles.
          if (!signal.aborted) console.warn("Attached fonts are unavailable:", error);
          return [];
        }
      };
      const [Octopus, text, attached] = await Promise.all([
        load(absolute(engine.script)),
        read(src, signal).then((response) => response.text()),
        listFonts(),
      ]);
      if (renderer !== current) return;
      // The worker looks for its WebAssembly beside itself; published assets have other names.
      const bootstrap = `self.Module={locateFile:(path)=>path.endsWith(".wasm")?` +
        `${JSON.stringify(absolute(engine.wasm))}:path};` +
        `importScripts(${JSON.stringify(absolute(engine.worker))});`;
      current.worker = URL.createObjectURL(new Blob([bootstrap], { type: "text/javascript" }));
      current.canvas = document.createElement("canvas");
      current.canvas.style.cssText = "position:absolute;pointer-events:none";
      element.append(current.canvas);
      const octopus = current.octopus = new Octopus({
        canvas: current.canvas,
        subContent: text,
        fonts: attached,
        workerUrl: current.worker,
        fallbackFont: absolute(engine.font),
        onError: (error) => queueMicrotask(() => fail(current, error)),
      });
      // The worker answers once libass and every font are in memory.
      octopus.worker.addEventListener("message", (event) => {
        if (event.data?.target !== "get-styles" || renderer !== current) return;
        clearTimeout(current.timer);
        fit();
        sync();
        ctx.emit("ready", { src });
      });
      current.timer = setTimeout(() => fail(current, new Error("the renderer timed out")), 90_000);
      octopus.worker.postMessage({ target: "get-styles" });
      fit();
      sync();
    } catch (error) {
      if (error?.name !== "AbortError") fail(current, error);
    }
  }

  return {
    element,
    setProp(name, value) {
      props[name] = value;
      if (name === "src" || name === "engine") {
        if (name === "src" && value !== started) stop();
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(start);
        }
      } else if (name === "videoWidth" || name === "videoHeight") {
        fit();
      } else {
        sync(name);
      }
    },
    destroy() {
      observer.disconnect();
      stop();
    },
  };
}
