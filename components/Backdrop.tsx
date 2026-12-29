// The window's own background: one picture behind the bars, the sidebar and the content alike.
// Behind a page's header it is sharp. Below the header the same picture shows
// blurred and muted, and that border moves with the page. Pages without a header show only the quiet one.
// The bars and side panels lie over it with one shared tint (`ink.frame`).
import {
  type AnimatedValue,
  cleanup,
  computed,
  Image,
  type JSX,
  ShaderEffect,
  shadersAvailable,
  signal,
  untracked,
  View,
  windowSize,
} from "nsh";
import { CoverBlend, CoverWash } from "../player/PlayingTone";
import type { Art } from "../model";
import { useArt } from "../api/artwork";
import { signedIn } from "../api/client";
import {
  ambient,
  backdropBlur,
  backdropDarkest,
  backdropLightest,
  backdropShown,
  backdropShrink,
  playing,
} from "../store";
import {
  barHeight,
  channels,
  compact,
  fill,
  ink,
  light,
  reduceMotion,
  reduceTransparency,
  splitBar,
} from "../theme";

/** The picture under a page's header, sharp until the page scrolls. */
export interface HeroPicture {
  art: () => Art | undefined;
  /** How far the page has scrolled. */
  y: AnimatedValue;
  /** What stays in view where the window crops it. */
  position?: string;
  /** The height of the header. The sharp picture ends there and moves up with it. */
  end: () => number;
  /** Darkens the picture under the text. Other pages bring shades of their own. */
  shaded?: boolean;
  /** Darkens all of it, for a page with text everywhere. */
  dimmed?: boolean;
}
interface Shown {
  id: number;
  art: () => Art | undefined;
  hero?: HeroPicture;
}
const pages = signal<Shown[]>([]);
let serial = 0;

/** Shows a page's artwork behind the whole window while the page is mounted. */
export function useBackdrop(art: () => Art | undefined, hero?: HeroPicture) {
  const page = { id: ++serial, art, hero };
  let mounted = true;
  queueMicrotask(() => {
    if (mounted) pages.set([...untracked(pages), page]);
  });
  cleanup(() => {
    mounted = false;
    queueMicrotask(() => pages.set(untracked(pages).filter((p) => p !== page)));
  });
}

/** The page's color over the blurred picture: 1 hides it. Dark art would turn light pages gray. */
const veil = () => {
  const usual = 1 - backdropShown() / 100 * (light() ? 0.5 : 1);
  // Without the shader, cover the picture until even a white one stays below the limit.
  return light() || shaded() ? usual : Math.max(usual, 1 - backdropLightest() / 100 / WHITE);
};
/** A sharp picture has to be drawn in full size, where the shader is too slow. */
const shaded = () => shadersAvailable() && backdropShrink() > 1;
/** What is left of white after `ink.backdropTone`. */
const WHITE = 0.6;

/** Bends the brightness into the limits and keeps the colors. Near the upper one it flattens out
 * softly, so that a bright part has no hard edge. */
const limitShader = /* wgsl */ `
struct Uniforms { page: vec4f, veil: f32, darkest: f32, lightest: f32 };
fn shade(uv: vec2f) -> vec4f {
  let c = vec4f(mix(sample_content(uv).rgb, uniforms.page.rgb, uniforms.veil), 1.0);
  let high = max(uniforms.lightest, 0.001);
  let low = min(uniforms.darkest, high);
  let was = dot(c.rgb, vec3f(0.299, 0.587, 0.114));
  let knee = high * 0.6;
  var now = was;
  if (high < 0.999 && was > knee) {
    now = knee + (high - knee) * (1.0 - exp((knee - was) / (high - knee)));
  }
  let rgb = c.rgb * now / max(was, 0.001) * (high - low) / high + vec3f(low);
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), c.a);
}`;

/** Keeps the blurred picture between the darkest and the lightest that someone chose. */
function Limited(p: { children: (loaded: () => void) => JSX.Element }) {
  // At rest the shader does not notice a picture that arrives. A trace of opacity makes it look again.
  const nudged = signal(false);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const loaded = () => {
    for (const wait of [30, 300]) {
      const timer = setTimeout(() => {
        timers.delete(timer);
        nudged.update((on) => !on);
      }, wait);
      timers.add(timer);
    }
  };
  cleanup(() => timers.forEach(clearTimeout));
  const bounded = computed(() =>
    !light() && shaded() && (backdropDarkest() > 0 || backdropLightest() < 100)
  );
  return (
    <ShaderEffect
      testID="backdrop-limits"
      source={bounded() ? limitShader : undefined}
      // The veil is a number here too: a change of the content makes the shader take a new picture of it.
      uniforms={{
        page: [...channels(ink.page).map((c) => c / 255), 1],
        veil: veil(),
        darkest: backdropDarkest() / 100,
        lightest: backdropLightest() / 100,
      }}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: windowSize().width / backdropShrink(),
        height: windowSize().height / backdropShrink(),
        transformOrigin: "0% 0%",
        transform: [{ scale: backdropShrink() }],
      }}
    >
      <View style={[fill, { backgroundColor: ink.page }]}>
        <View style={[fill, { opacity: nudged() ? 0.998 : 1 }]}>{p.children(loaded)}</View>
        {bounded() ? null : <View style={[fill, { backgroundColor: ink.page, opacity: veil() }]} />}
      </View>
    </ShaderEffect>
  );
}

export function Backdrop() {
  const top = computed(() => pages()[pages().length - 1]);
  // A page without artwork shows that of its section, what is playing, or the last picture.
  let last: Art | undefined;
  const chosen = computed(() => {
    const now = pages().map((page) => page.art()).findLast((art) => !!art) || playing()?.image;
    last = signedIn() ? now ?? last : undefined;
    return now ?? last;
  });
  const cover = computed(() => !!playing()?.image && chosen() === playing()?.image);
  const src = useArt(() => cover() ? undefined : chosen());
  const quiet = computed(() =>
    ambient() && backdropShown() > 0 && !reduceTransparency() && (cover() || !!src())
  );
  return (
    <View testID="backdrop" style={[fill, { overflow: "hidden", pointerEvents: "none" }]}>
      {quiet()
        ? (
          <Limited>
            {(loaded) =>
              cover()
                ? (
                  <CoverBlend>
                    {(art) => (
                      <CoverWash art={art} position={top()?.hero?.position} loaded={loaded} />
                    )}
                  </CoverBlend>
                )
                : (
                  <Image
                    src={src()}
                    onLoadEnd={loaded}
                    blurRadius={backdropBlur() * 0.5 / backdropShrink()}
                    style={[fill, {
                      objectFit: "cover",
                      // The same crop as the sharp picture, so the two meet.
                      objectPosition: top()?.hero?.position ?? "50% 50%",
                      filter: ink.backdropTone,
                    }]}
                  />
                )}
          </Limited>
        )
        : reduceTransparency()
        ? null
        : <View style={[fill, { backgroundImage: ink.glow }]} />}
      <Each
        of={top()?.hero ? [top()!] : []}
        key={(page) =>
          page.id}
      >
        {(page) => <Sharp hero={page().hero!} />}
      </Each>
    </View>
  );
}

/** How far the sharp picture takes to turn into the blurred one, and how much of that lies below the header. */
const EDGE = 280;
const BELOW = 80;
/** Leaves and arrives slowly, so that no line shows where the change begins or ends. */
const fading = [[0, "ff"], [15, "f2"], [30, "d1"], [50, "80"], [70, "2e"], [85, "0d"], [100, "00"]];

/**
 * What lies behind a page's header, as large as the window. It stays in place, and its lower
 * edge moves with the page: sharp above the header's end, blurred below it.
 */
export function HeroLayer(p: {
  y: AnimatedValue;
  end: () => number;
  children: JSX.Element;
}) {
  const height = () => barHeight + (splitBar() ? 48 : 0) + p.end() + BELOW;
  const mask = () => {
    const from = Math.max(0, 1 - EDGE / height()) * 100;
    const stops = fading.map(([at, seen]) =>
      `#000000${seen} ${(from + (100 - from) * Number(at) / 100).toFixed(1)}%`
    );
    return "linear-gradient(to bottom, #000000 0%, " + stops.join(", ") + ")";
  };
  // The frame moves with the page, and its content moves back by the same distance.
  const { up, down } = untracked(() => ({
    up: p.y.interpolate({ inputRange: [-1000, 4000], outputRange: [1000, -4000], ...held }),
    down: p.y.interpolate({ inputRange: [-1000, 4000], outputRange: [-1000, 4000], ...held }),
  }));
  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height: height(),
        overflow: "hidden",
        pointerEvents: "none",
        maskImage: mask(),
        transform: [{ translateY: up }],
      }}
    >
      <View
        style={{
          width: "100%",
          height: windowSize().height,
          transform: [{ translateY: down }],
        }}
      >
        {p.children}
      </View>
    </View>
  );
}
const held = { extrapolate: "clamp" } as const;

function Sharp(p: { hero: HeroPicture }) {
  const hero = untracked(() => p.hero);
  const src = useArt(hero.art);
  return (
    <HeroLayer y={hero.y} end={hero.end}>
      <Soft src={src()} position={hero.position ?? "50% 50%"} />
      {hero.shaded && src() ? <HeroShade /> : null}
      {hero.dimmed && src()
        ? <View style={[fill, { backgroundColor: ink.page, opacity: 0.45 }]} />
        : null}
    </HeroLayer>
  );
}

/** How long a new picture takes to cover the one before it. */
const CHANGE = 1600;

/** A background that fills its place and changes softly, darkened by `dim` for what stands on it. */
export function SoftArt(p: { art?: Art; position?: string; dim: number }) {
  const src = useArt(() => p.art);
  return (
    <>
      <Soft src={src()} position={p.position ?? "50% 30%"} />
      {src()
        ? (
          <View
            style={[fill, { backgroundColor: "#07070a", opacity: p.dim, pointerEvents: "none" }]}
          />
        )
        : null}
    </>
  );
}

/** A picture that the next one covers softly. The first one is there at once. */
function Soft(p: { src?: Art; position: string }) {
  let now: Art | undefined;
  let before: Art | undefined;
  const layers = computed(() => {
    const src = p.src;
    if (src !== now) [before, now] = [now, src];
    return now ? [before, now].filter((art) => !!art) as Art[] : [];
  });
  return (
    <Each of={layers()} key={(src) => String(src)}>
      {(src, i) => <Layer src={src()} position={p.position} soft={untracked(i) > 0} />}
    </Each>
  );
}

function Layer(p: { src: Art; position: string; soft: boolean }) {
  const shown = signal(untracked(() => !p.soft || reduceMotion()));
  // It has to be drawn once unseen, or it would not fade in.
  const timer = untracked(shown) ? undefined : setTimeout(() => shown.set(true), 60);
  cleanup(() => clearTimeout(timer));
  return (
    <Image
      testID="backdrop-sharp"
      src={p.src}
      style={[fill, {
        objectFit: "cover",
        objectPosition: p.position,
        opacity: shown() ? 1 : 0,
        transitionProperty: "opacity",
        transitionDuration: CHANGE,
      }]}
    />
  );
}

/** Darkens the picture under a header's text. */
export function HeroShade() {
  return (
    <>
      <View style={[fill, { backgroundImage: compact() ? ink.narrowFade : ink.ambientSide }]} />
      <View style={[fill, { backgroundImage: ink.ambientDim }]} />
    </>
  );
}
