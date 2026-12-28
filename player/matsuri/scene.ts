/**
 * The festival street. The eye stands low between the stalls, and the horizon
 * lies low in the picture, so that upright things stay upright and the sky
 * takes most of it. Stalls are the two long walls of the street, where each
 * point of the picture finds its place by its depth. People and lanterns are
 * flat shapes at their depth. All fireworks are formulas of their age.
 */
export const matsuriShader = /* wgsl */ `
struct Uniforms {
  shells: array<vec4f, 36>,
  now: vec4f,
  sound: vec4f,
  light: vec4f,
  place: vec4f,
  cloth: vec4f,
  other: vec4f,
};

const HORIZON = 0.73;
const FOCAL = 0.95;
const EYE = 1.42;
const WIDE = 3.3;
const TAU = 6.2831853;
// Meters from gate to gate, as in evening.ts, and how far the first one is.
const STREET = 37.8;
const GATE = 26.6;
// Meters from post to post, and to the first one that is seen.
const STALL = 2.7;
const POST = 5.0;
const WARM = vec3f(1.0, 0.56, 0.22);

// Two rounds of whole numbers: enough for the eye, and cheap for each point.
fn rand(a: i32, b: i32) -> f32 {
  var n = bitcast<u32>(a) * 1597334677u ^ (bitcast<u32>(b) + 71u) * 3812015801u;
  n = (n ^ (n >> 15u)) * 2246822519u;
  return f32((n ^ (n >> 13u)) >> 8u) / 16777215.0;
}
fn own(a: i32, b: i32) -> f32 {
  return rand(a + i32(uniforms.now.y) * 131, b);
}
// The way walked, in meters. It never starts anew: another street is farther along the same way.
fn walked() -> f32 {
  return uniforms.place.x;
}
fn raining() -> f32 {
  return max(uniforms.place.z, 0.0);
}
fn falling() -> f32 {
  return abs(uniforms.place.z);
}
fn noise(p: vec2f) -> f32 {
  let c = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand(c.x, c.y), rand(c.x + 1, c.y), s.x),
    mix(rand(c.x, c.y + 1), rand(c.x + 1, c.y + 1), s.x), s.y);
}
fn clouds(p: vec2f) -> f32 {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.29 + noise(p * 4.3 + 3.1) * 0.16;
}
// The light of the fireworks. Blue and violet look darker than they are, so they get more.
fn lit_by() -> vec3f {
  let c = uniforms.light.rgb;
  let seen = dot(c, vec3f(0.3, 0.59, 0.11)) / max(max(c.r, max(c.g, c.b)), 0.001);
  return c * (1.75 - 0.95 * seen);
}
fn line(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0));
}
fn box(p: vec2f, half: vec2f) -> f32 {
  let d = abs(p) - half;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}
fn soft(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
fn cover(d: f32, blur: f32) -> f32 {
  return 1.0 - smoothstep(-blur, blur, d);
}

// One shell: a rocket with its tail, then stars on a ball, each with a trail.
fn shell(i: i32, p: vec2f, aspect: f32, px: f32) -> vec3f {
  let a = uniforms.shells[i * 3];
  let b = uniforms.shells[i * 3 + 1];
  let c = uniforms.shells[i * 3 + 2];
  if (b.w <= 0.0) {
    return vec3f(0.0);
  }
  let age = a.z;
  let spread = min(aspect * 0.5, 1.0) * 0.96;
  let home = vec2f(a.x * spread, a.y * HORIZON);
  let kind = i32(c.w);
  if (age < 0.0) {
    // It slows down as it rises, and leaves a thread of sparks.
    let t = clamp(1.0 + age / 1.15, 0.0, 1.0);
    let up = 1.0 - (1.0 - t) * (1.0 - t);
    let start = vec2f(b.y * spread, 0.02);
    let at = mix(start, home, up);
    let tail = mix(start, home, max(0.0, up - 0.13 * (1.2 - t)));
    let d = line(p, tail, at);
    let along = clamp(dot(p - tail, at - tail) / max(dot(at - tail, at - tail), 1e-6), 0.0, 1.0);
    let spark = 0.6 + 0.4 * rand(i32(p.y * 260.0), i32(uniforms.now.x * 24.0));
    let thread = exp(-d * d / (px * px * 2.2)) * along * along * spark;
    let head = exp(-distance(p, at) / (px * 2.4));
    return vec3f(1.0, 0.72, 0.4) * (thread * 0.8 + head * 1.2) * smoothstep(0.0, 0.12, t);
  }
  let life = b.z;
  let size = a.w * 0.45;
  let willow = kind == 2;
  let drag = select(2.9, 1.25, willow);
  let grown = 1.0 - exp(-age * drag);
  let most = size * grown;
  var q = p - home;
  let rough = length(q);
  let flash = b.w * exp(-age * 9.0) * exp(-rough / (size * 0.5 + 0.02));
  var out = c.rgb * flash * 0.9;
  if (rough > size * 1.35 + 0.02 && q.y > -size * 2.6) {
    return out;
  }
  // The further out on its way, the longer a star has been falling.
  let fall = select(0.035, 0.055, willow);
  let far = clamp(length(q + vec2f(0.0, fall * age * age * 0.5)) / max(size, 0.001), 0.0, 0.97);
  let since = age * (1.0 - exp(log(1.0 - far) / (drag * max(age, 0.05))));
  q.y += fall * since * since * select(0.6, 1.5, willow) + fall * age * age * select(0.4, 0.25, willow);
  let r = length(q);
  if (r > most * 1.1 + px * 3.0) {
    return out;
  }
  let fade = clamp(1.0 - age / life, 0.0, 1.0);
  let angle = atan2(q.y, q.x) / TAU + 0.5;
  let seed = i32(b.x);
  let rings = select(6, 2, kind == 3);
  for (var j = 0; j < rings; j++) {
    // Rings of a ball, seen from the side.
    let turn = (f32(j) + 0.6) / f32(rings) * 1.5708;
    let count = floor(select(14.0 + 40.0 * sin(turn), 40.0, kind == 4));
    let u = angle * count + f32(j) * 0.37;
    let id = i32(floor(u)) % i32(count);
    let h = rand(seed + j * 53, id);
    let off = (fract(u) - 0.5 - (h - 0.5) * 0.6) / count * TAU * r;
    var reach = most * sin(min(turn + (rand(seed + id, j + 9) - 0.6) * 0.42, 1.5708)) * (0.95 + 0.07 * h);
    if (kind == 4) {
      reach = most * select(0.4, 1.0, j < 3) * (0.97 + 0.05 * h);
    }
    let streak = select(select(0.55, 0.09, kind == 1 || kind == 4), 0.8, willow) * reach;
    let along = clamp((r - reach + streak) / max(streak, 0.0001), 0.0, 1.0);
    let width = px * (0.75 + 0.75 * (1.0 - age / life));
    let past = max(r - reach, 0.0) + max(reach - streak - r, 0.0);
    let d2 = (off * off + past * past) / (width * width);
    if (d2 > 30.0) {
      continue;
    }
    let blink = rand(id + j * 97, i32(uniforms.now.x * 22.0) + seed);
    let glitter = mix(1.0, step(0.45, blink) * 1.9, clamp(uniforms.sound.y * 0.9 + (1.0 - fade) * 0.5, 0.0, 1.0));
    var hue = mix(c.rgb, vec3f(1.0, 0.95, 0.86), exp(-age * 5.0) * 0.8);
    if (j < rings / 2 && !willow && kind != 3) {
      let two = uniforms.shells[i * 3 + 2].w;
      hue = mix(hue, mix(vec3f(1.0, 0.8, 0.45), uniforms.other.rgb, step(0.5, fract(f32(seed) * 0.37 + two))), 0.75);
    }
    let shine = pow(fade, select(1.5, 1.05, willow)) * mix(along * along, 1.0, select(0.0, 1.0, kind == 1));
    let core = exp(-d2) * shine * glitter * 1.55;
    let halo = exp(-sqrt(d2) * 0.85) * shine * 0.2;
    out += hue * (core + halo) * smoothstep(0.0, 0.05, age);
  }
  let ball = r / max(most, 0.01);
  out += c.rgb * exp(-ball * ball * 2.2) * fade * fade * 0.075;
  return out;
}

fn sky(p: vec2f, aspect: f32, px: f32) -> vec3f {
  let up = clamp(p.y / HORIZON, 0.0, 1.0);
  var col = mix(vec3f(0.055, 0.042, 0.085), vec3f(0.006, 0.009, 0.03), pow(up, 0.55));
  col += vec3f(0.16, 0.065, 0.03) * exp(-up * 7.0) * (0.75 + 0.25 * uniforms.sound.x);
  let bad = falling();
  let cell = floor(p * 46.0);
  let h = rand(i32(cell.x), i32(cell.y) + 900);
  let at = (cell + 0.2 + 0.6 * vec2f(rand(i32(cell.x), i32(cell.y)), h)) / 46.0;
  let star = step(0.72, h) * exp(-distance(p, at) / (px * 0.7)) * (0.35 + 0.3 * sin(uniforms.now.x * (1.0 + h * 2.0) + h * 40.0));
  col += vec3f(0.7, 0.78, 1.0) * star * smoothstep(0.15, 0.6, up) * (1.0 - bad);
  // What burned before hangs as smoke, and what burns now lights it.
  let drift = vec2f(uniforms.now.x * 0.018, uniforms.now.x * -0.006);
  let haze = clouds(p * vec2f(2.3, 3.6) + drift);
  let body = smoothstep(0.38, 0.85, haze) * (0.12 + uniforms.sound.z) * smoothstep(0.02, 0.3, up);
  var moon = vec3f(0.0);
  // The moon stands aside, and not in every sky. Smoke covers it, and leaves a wider, softer light.
  if (uniforms.place.w > 0.0) {
    let m = p - vec2f(-0.34 * aspect, 0.56);
    let away = length(m);
    let veil = 1.0 - exp(-body * 2.6);
    let disc = cover(away - 0.026, px * 1.3);
    let seas = 0.8 + 0.2 * smoothstep(0.25, 0.75, clouds(m * 34.0 + 7.0));
    let edge = max(away - 0.022, 0.0);
    moon = uniforms.place.w * (vec3f(1.0, 0.93, 0.78) * disc * seas * 1.5 * (1.0 - veil)
      + vec3f(0.95, 0.8, 0.58) * (0.3 * exp(-edge * 42.0) + 0.13 * exp(-edge * 9.0)) * (1.0 - 0.6 * veil));
  }
  var fire = vec3f(0.0);
  for (var i = 0; i < 12; i++) {
    fire += shell(i, p, aspect, px);
  }
  // A bright sky makes the moon pale.
  let bright = max(uniforms.light.r, max(uniforms.light.g, uniforms.light.b));
  col += moon * 1.3 * (1.0 - 0.35 * bright);
  let toward = exp(-abs(p.x - uniforms.light.w * aspect * 0.5) * 1.6);
  col += body * (uniforms.light.rgb * (0.1 + 0.32 * toward) + vec3f(0.012, 0.012, 0.02));
  return col + fire * (1.0 - body * 0.35);
}

// Hills, and at the end of the street a torii or a tower of roofs.
fn far_away(p: vec2f, base: vec3f, px: f32) -> vec3f {
  var col = base;
  let flash = uniforms.light.rgb;
  for (var i = 0; i < 2; i++) {
    let k = f32(i);
    let x = p.x * (1.1 + k * 0.9) + uniforms.now.y * 0.013 + k * 4.0;
    let top = uniforms.place.y * (0.16 - 0.07 * k) * (0.45 + noise(vec2f(x * 1.7, k)) * 0.8 + 0.1 * noise(vec2f(x * 14.0, 3.0)));
    let near = cover(p.y - top, px * 1.5);
    let edge = exp(-abs(p.y - top) * 60.0);
    let hill = mix(vec3f(0.016, 0.017, 0.036), vec3f(0.012, 0.009, 0.018), k) + flash * (0.035 + 0.09 * edge);
    col = mix(col, hill, near);
    // Windows of the town.
    let c = floor(p * vec2f(120.0, 150.0));
    let lamp = step(0.955, rand(i32(c.x) + i * 40, i32(c.y))) * step(p.y, top * 0.55) * k;
    col += WARM * lamp * 0.22 * near;
  }
  return col;
}

// A torii or a tower of roofs at the end of a street, this many meters away. The
// last value tells how much it covers.
fn gate(p: vec2f, number: i32, depth: f32, eye: f32, px: f32) -> vec4f {
  let flash = uniforms.light.rgb;
  let q = vec2f(p.x * depth / FOCAL + eye * mix(1.0, 0.6, smoothstep(8.0, GATE, depth)), p.y * depth / FOCAL + EYE);
  let blur = px * depth / FOCAL;
  var d = 100.0;
  var paint = vec3f(0.62, 0.085, 0.035);
  if (own(number, 90) < 0.6) {
    let lean = 2.75 - q.y * 0.035;
    d = box(vec2f(abs(q.x) - lean, q.y - 3.2), vec2f(0.27, 3.2));
    let bow = q.x * q.x * 0.022;
    d = min(d, box(vec2f(q.x, q.y - 6.55 - bow), vec2f(4.2, 0.27)));
    d = min(d, box(vec2f(q.x, q.y - 5.25), vec2f(3.4, 0.17)));
    d = min(d, box(vec2f(q.x, q.y - 5.9), vec2f(0.24, 0.55)));
    if (q.y > 6.62 + bow) {
      paint = vec3f(0.03, 0.02, 0.03);
    }
  } else {
    paint = vec3f(0.2, 0.05, 0.03);
    for (var i = 0; i < 4; i++) {
      let k = f32(i);
      let y = q.y - 2.2 - k * 2.05;
      let half = 3.3 - k * 0.52;
      let curl = pow(abs(q.x) / half, 3.0) * 0.38;
      let slope = max(abs(q.x) - half, max(y - 0.62 + abs(q.x) * 0.24 - curl, -(y - curl)));
      var wall = box(vec2f(q.x, y + 0.75), vec2f(half * 0.55, 0.8));
      if (i == 0) {
        // The street goes through below.
        wall = max(wall, -box(vec2f(q.x, q.y), vec2f(1.35, 2.05)));
      }
      if (wall < 0.0 && slope > 0.0) {
        paint = vec3f(0.95, 0.42, 0.13) * (0.45 + 0.55 * step(0.28, fract(q.x * 1.6)));
      }
      d = min(d, min(slope, wall));
    }
    d = min(d, box(vec2f(q.x, q.y - 10.6), vec2f(0.07, 1.5)));
  }
  let lit = 0.95 * exp(-q.y * 0.17) + 0.12;
  let mist = vec3f(0.17, 0.078, 0.045);
  let color = paint * (lit * (0.8 + 0.25 * uniforms.sound.x) + flash * 0.9) + vec3f(0.02, 0.012, 0.02);
  return vec4f(mix(color, mist, smoothstep(GATE, GATE + 14.0, depth) * 0.8), cover(d, blur));
}

// The words on the signs, 32 by 32 points for each character, from the font Yuji Boku
// (Copyright 2021 The Yuji Project Authors, SIL Open Font License 1.1).
const GLYPHS = array<u32, 320>(
  // か
  0x0u, 0x0u, 0x0u, 0x800u, 0xc00u, 0xe1eu, 0xe7cu, 0xff8u,
  0xff0u, 0x6000fe0u, 0xe000f80u, 0x1e001fc0u, 0x3e003fc0u, 0x3c007fe0u, 0x7c00f1e0u, 0x7c01e1f0u,
  0x7803c0f0u, 0x7807c0f8u, 0x78078078u, 0x70078038u, 0x78038u, 0x7c000u, 0x7e000u, 0x7f800u,
  0x3fe00u, 0x1ff00u, 0xff00u, 0x3e00u, 0xc00u, 0x0u, 0x0u, 0x0u,
  // き
  0x0u, 0x6000u, 0xffff80u, 0x1ffffe0u, 0x3ffffc0u, 0x1ffff80u, 0x7fc00u, 0x70000u,
  0x70000u, 0xe0000u, 0x1e0000u, 0x3fffe00u, 0x7fffe00u, 0x3fffe00u, 0x1fff800u, 0x700000u,
  0x700000u, 0xff8000u, 0xffe000u, 0x1fff800u, 0x1fffc00u, 0x1e3fc00u, 0x7e00u, 0x3c00u,
  0x7c00u, 0x1fc00u, 0x3f800u, 0x7e000u, 0xfc000u, 0xf8000u, 0xe0000u, 0x0u,
  // 氷
  0x0u, 0x0u, 0xf000u, 0x3e000u, 0x3c000u, 0x3c000u, 0x3c3c0c0u, 0x783c3c0u,
  0xf83c780u, 0x7c38780u, 0x3e38700u, 0x1fbfc00u, 0x7fff8cu, 0x3ffff8u, 0x1ffff8u, 0x3fbcf0u,
  0x7b9e20u, 0x1f39f00u, 0x7e38f80u, 0xfe38780u, 0x3fc383c0u, 0x7f8381e0u, 0x7f8380e0u, 0x7f0380f0u,
  0x7e03827cu, 0x3803fe1cu, 0x3fc00u, 0x3f800u, 0x3e000u, 0x38000u, 0x0u, 0x0u,
  // た
  0x0u, 0x0u, 0x0u, 0x1c000u, 0x3e01eu, 0x3f03cu, 0x3f8f8u, 0x7f9f0u,
  0x7ffe0u, 0x77fc0u, 0xfff80u, 0xfff00u, 0x7fe00u, 0x3ff00u, 0x1807f00u, 0xff00f80u,
  0x1ffc0f80u, 0xffe0780u, 0x3ff07c0u, 0xf87c0u, 0x3c0u, 0x3e0u, 0x3e0u, 0x1e0u,
  0x1f0u, 0x1fe000f0u, 0x3ff000f8u, 0x7fe00060u, 0x3f800000u, 0x0u, 0x0u, 0x0u,
  // こ
  0x0u, 0x3f0u, 0x7ff0u, 0x1ffe0u, 0xfff80u, 0x3ffe00u, 0x7ff800u, 0x1ffc000u,
  0x3ff0000u, 0x7f80000u, 0xff00000u, 0xfc00000u, 0xfc00000u, 0x7c00000u, 0x3e00000u, 0xf00000u,
  0x780000u, 0x3c0000u, 0xe0000u, 0x78000u, 0x1c000u, 0xe000u, 0x3000u, 0x1c00u,
  0x1e00u, 0x1fc00u, 0xffc00u, 0x7ff800u, 0x1fff000u, 0x1ffe000u, 0x1ff0000u, 0x0u,
  // 焼
  0x0u, 0x0u, 0x70000u, 0xe0000u, 0x1e0030u, 0x1e0070u, 0x3fe00e0u, 0x7fff1e0u,
  0x7fff1e0u, 0xeec1c0u, 0x1ece1c0u, 0x1eddfc0u, 0x3ffffc4u, 0x7fffdccu, 0xffeddcu, 0xe1cffcu,
  0x7ffc5f8u, 0xffff9f0u, 0xffffbc0u, 0x1ff7e0u, 0x41f87e0u, 0xc1dcfe0u, 0x1c1dce70u, 0x1c1cee70u,
  0x3c1c7c38u, 0x7e78783cu, 0x7ff8381eu, 0x7ff01e0eu, 0x3fc00e00u, 0x0u, 0x0u, 0x0u,
  // 金
  0x0u, 0x0u, 0x0u, 0xe000u, 0x1f000u, 0x3e000u, 0x7e000u, 0xee000u,
  0x1c7000u, 0x3c7800u, 0x783c00u, 0x701c00u, 0xe70e00u, 0x3ffff00u, 0x7dfff80u, 0x1fc1e380u,
  0x3f8fc1c0u, 0x3f3fffe0u, 0x7f7ffe70u, 0x7e39fc38u, 0x71c21cu, 0x79ce08u, 0x3dde00u, 0x1ddc00u,
  0x3fd800u, 0x1fffd80u, 0x3ffff80u, 0x3c03f00u, 0x600u, 0x0u, 0x0u, 0x0u,
  // 魚
  0x0u, 0x7800u, 0x3cf800u, 0xfff800u, 0xfffc00u, 0xfffe00u, 0x3e1f00u, 0x1e0fc0u,
  0xf07e0u, 0x38f81f8u, 0xffffdfcu, 0x1ffffff0u, 0x3fc7ffc0u, 0x7c38780u, 0x7cf8700u, 0x3dfff00u,
  0x3ffff00u, 0x3c3ff00u, 0x1e38700u, 0x1ffc700u, 0x1ffff00u, 0x1ffff00u, 0x3cc3e80u, 0x78c31c0u,
  0xf1c71c0u, 0x1e1e71e0u, 0x3e1e79f0u, 0x3c1c78f8u, 0x7c1c70f8u, 0x38187070u, 0x2070u, 0x0u,
  // そ
  0x0u, 0xffc000u, 0x1fffc00u, 0x3fffc00u, 0x3fff000u, 0x1ff0000u, 0x1ff0000u, 0x7f8000u,
  0x1fe000u, 0xff000u, 0x7f800u, 0x3fc00u, 0xfe00u, 0x7f00u, 0x3fc0u, 0x3c001fe0u,
  0x7fff9ff0u, 0x7ffffffcu, 0xfcffffeu, 0x7e00ffcu, 0x1f00000u, 0xf00000u, 0xf00000u, 0x780000u,
  0x780000u, 0x780000u, 0x780000u, 0x780000u, 0xf00000u, 0xf00000u, 0xe00000u, 0x0u,
  // ば
  0x0u, 0x0u, 0x0u, 0x20000u, 0x60000u, 0x60000u, 0x70004u, 0x1fffe0cu,
  0x1ffff0cu, 0x1fffe0eu, 0x80e000eu, 0x380e000eu, 0x798e000eu, 0x738e000eu, 0x678e000eu, 0x70e001eu,
  0xfe01eu, 0xff81eu, 0xff81eu, 0x1ffc0eu, 0x3f3e0eu, 0x7f1f0eu, 0x7f8f0eu, 0xf7e70eu,
  0xf3ff0eu, 0xe1fe0eu, 0x707e1cu, 0x1c1cu, 0x8u, 0x0u, 0x0u, 0x0u,
);
// Shaved ice, octopus balls, goldfish, fried noodles, and ice alone.
const WORDS = array<vec4i, 5>(
  vec4i(0, 1, 2, -1), vec4i(3, 4, 5, 1), vec4i(6, 7, -1, -1), vec4i(5, 1, 8, 9), vec4i(2, -1, -1, -1),
);
const LONG = array<f32, 5>(3.0, 4.0, 2.0, 4.0, 1.0);

fn dot_of(glyph: i32, x: i32, y: i32) -> f32 {
  if (x < 0 || y < 0 || x > 31 || y > 31) {
    return 0.0;
  }
  return f32((GLYPHS[glyph * 32 + y] >> u32(x)) & 1u);
}
// Ink of one character, with q from 0 to 1 from its top left.
fn letter_ink(glyph: i32, q: vec2f, blur: f32) -> f32 {
  let p = q * 32.0 - 0.5;
  let c = vec2i(floor(p));
  let f = fract(p);
  let v = mix(mix(dot_of(glyph, c.x, c.y), dot_of(glyph, c.x + 1, c.y), f.x),
    mix(dot_of(glyph, c.x, c.y + 1), dot_of(glyph, c.x + 1, c.y + 1), f.x), f.y);
  return smoothstep(0.5 - blur, 0.5 + blur, v);
}

struct Wall {
  color: vec3f,
  solid: f32,
  depth: f32,
  glow: vec3f,
};

fn stalls(p: vec2f, eye: f32, px: f32) -> Wall {
  let side = select(-1.0, 1.0, p.x > 0.0);
  let z = (WIDE - side * eye) * FOCAL / max(abs(p.x), 0.0001);
  let y = EYE + p.y * z / FOCAL;
  var out = Wall(vec3f(0.0), 0.0, z, vec3f(0.0));
  if (z > 25.0 || y < 0.0 || y > 3.6) {
    return out;
  }
  let t = uniforms.now.x;
  let bass = uniforms.sound.x;
  let wide = STALL;
  let along = (z + walked() - POST) / wide;
  // No stall stands beside a gate.
  let middle = (floor(along) + 0.5) * wide + POST - GATE;
  if (abs(middle - round(middle / STREET) * STREET) < 1.7) {
    return out;
  }
  let id = i32(floor(along)) * 2 + i32(side > 0.0);
  let u = fract(along);
  let grain = px * z / FOCAL;
  let stretch = grain * z / WIDE;
  let detail = 1.0 - smoothstep(0.03, 0.2, stretch);
  let h = own(id, 1);
  var cloth = uniforms.cloth.rgb;
  if (h < 0.42) {
    cloth = vec3f(0.78, 0.07, 0.045);
  } else if (h < 0.62) {
    cloth = vec3f(0.08, 0.19, 0.5);
  } else if (h < 0.8) {
    cloth = vec3f(0.9, 0.52, 0.1);
  }
  let lamp = 0.86 + 0.16 * bass + 0.04 * sin(t * 7.0 + h * 50.0);
  let flash = lit_by();
  let edge = 2.02 + 0.035 * sin(u * 17.0 + t * 1.7 + h * 20.0) + 0.02 * sin(u * 41.0 - t * 2.3);
  let top = 2.72 + 0.1 * own(id, 2) - 0.1 * abs(u - 0.5);
  let post = min(u, 1.0 - u) * wide;
  var col = vec3f(0.0);
  if (y < 0.86) {
    // The table, with its cloth down to the ground.
    let fold = 0.8 + 0.2 * sin(u * 60.0 + h * 9.0) * detail;
    col = mix(cloth, vec3f(0.85, 0.78, 0.66), step(0.72, y / 0.86) * 0.6) * fold * (0.05 + 0.2 * y);
    col += cloth * flash * 0.22;
  } else if (y < edge) {
    // Light inside, goods in rows, and the one who sells them.
    let v = (y - 0.86) / 1.16;
    let glow = exp(-length(vec2f((u - 0.5) * 1.5, (v - 0.86) * 0.9)) * 1.9);
    col = mix(vec3f(0.24, 0.085, 0.03), vec3f(1.0, 0.62, 0.27), pow(glow, 1.4)) * lamp;
    col += vec3f(1.0, 0.8, 0.5) * exp(-length(vec2f((u - 0.5) * wide, (v - 0.9) * 1.16)) * 9.0) * 1.6 * lamp;
    // Masks on the wall, candied fruit on sticks, or many small things.
    let sort = own(id, 6);
    let across = select(select(21.0, 14.0, sort < 0.7), 9.0, sort < 0.36);
    let rows = select(select(8.0, 5.0, sort < 0.7), 5.0, sort < 0.36);
    let high = select(select(0.25, 0.4, sort < 0.7), 0.78, sort < 0.36);
    let place = vec2f(u * across + 0.5 * step(0.5, fract(v * rows * 0.5)), v * rows);
    let c = vec2f(fract(place.x) - 0.5, fract(place.y) - 0.5);
    let g = own(id * 31 + i32(place.x), i32(place.y) + 60);
    var thing = length(c * vec2f(1.0, 0.92)) - 0.27 - 0.09 * g;
    var paint = mix(vec3f(0.9, 0.16, 0.08), mix(vec3f(0.98, 0.78, 0.42), vec3f(0.95, 0.9, 0.82), step(0.72, g)), step(0.45, g));
    if (sort < 0.36) {
      thing = min(thing, line(vec2f(abs(c.x), c.y), vec2f(0.17, 0.2), vec2f(0.23, 0.38)) - 0.05);
      paint = mix(vec3f(0.95, 0.88, 0.76), vec3f(0.85, 0.13, 0.08), step(0.55, g));
      paint = mix(paint, vec3f(0.04, 0.02, 0.02), cover(length((vec2f(abs(c.x), c.y) - vec2f(0.13, 0.03)) * vec2f(1.0, 1.7)) - 0.045, 0.03));
    } else if (sort < 0.7) {
      thing = min(thing, max(abs(c.x) - 0.03, c.y));
      paint = mix(vec3f(0.82, 0.04, 0.03), vec3f(0.95, 0.5, 0.12), step(0.7, g));
    } else {
      paint = mix(paint, uniforms.other.rgb * 0.9, step(0.8, g));
    }
    paint += 0.5 * exp(-dot(c - vec2f(-0.1, 0.12), c - vec2f(-0.1, 0.12)) * 120.0);
    let item = cover(thing, 0.07 + stretch * across * 0.3) * step(floor(place.y) + 1.0, high * rows + 0.01) * detail;
    col = mix(col, paint * (0.24 + 0.85 * glow + 0.15 * v) * lamp, item * 0.92);
    let who = vec2f((u - 0.34 - 0.3 * own(id, 9)) * wide + 0.03 * sin(t * 0.9 + h * 30.0), y);
    let body = soft(length(who - vec2f(0.0, 1.62)) - 0.12, box(who - vec2f(0.0, 1.12), vec2f(0.15, 0.24)) - 0.08, 0.12);
    col = mix(col, vec3f(0.055, 0.025, 0.025), cover(body, 0.03 + stretch) * 0.92);
  } else if (y < top) {
    let band = step(0.5, fract(u * 5.0));
    let paint = mix(cloth, vec3f(0.93, 0.87, 0.76), mix(0.4, band, detail) * 0.9);
    let shade = 0.3 + 0.55 * exp(-(y - edge) * 2.6);
    col = paint * (shade * lamp * vec3f(0.95, 0.66, 0.42) + flash * 1.15);
    // Both sides of the street read from left to right.
    let board = vec2f((0.5 - u) * wide * side, y - 2.38);
    let word = i32(own(id, 5) * 4.99);
    let count = LONG[word];
    let plate = cover(box(board, vec2f(count * 0.17 + 0.07, 0.21)), 0.012 + stretch);
    col = mix(col, vec3f(1.0, 0.84, 0.6) * lamp * (0.6 + 0.4 * exp(-dot(board, board) * 3.0)) + flash * 0.25, plate);
    let place = board.x / 0.34 + count * 0.5;
    if (place > 0.0 && place < count && abs(board.y) < 0.17) {
      let ink = letter_ink(WORDS[word][i32(place)], vec2f(fract(place), 0.5 - board.y / 0.34), clamp(0.12 + stretch * 6.0, 0.12, 0.5));
      col = mix(col, mix(vec3f(0.55, 0.03, 0.02), vec3f(0.03, 0.05, 0.2), step(0.5, h)), ink * plate * detail);
    }
  }
  if (post < 0.045 && y < top) {
    col = vec3f(0.07, 0.03, 0.02) + flash * 0.1;
  }
  out.solid = cover(y - top, grain * 1.4) * (1.0 - smoothstep(21.0, 25.0, z));
  // Bare bulbs along the front.
  let every = 0.45;
  let b = vec2f((fract(along * wide / every) - 0.5) * every, y - 1.96 - 0.05 * sin(fract(along * wide / every) * 3.14));
  let far = length(vec2f(b.x * WIDE / max(z, WIDE), b.y));
  let bulb = exp(-far / (0.018 + grain * 0.8)) * 1.6 + exp(-far * 13.0) * 0.32;
  out.glow = vec3f(1.0, 0.7, 0.36) * bulb * lamp * (0.4 + 0.6 * detail) * exp(-z * 0.05);
  let mist = 1.0 - exp(-z * 0.045);
  out.color = mix(col, vec3f(0.2, 0.09, 0.05) + flash * 0.1, mist * 0.8);
  return out;
}

// The ground: stone in the warm light of the stalls, and the sky in it.
fn ground(p: vec2f, eye: f32, px: f32) -> vec3f {
  let z = EYE * FOCAL / max(-p.y, 0.0001);
  let x = eye + p.x * z / FOCAL;
  let grain = px * z * z / (EYE * FOCAL);
  let detail = 1.0 - smoothstep(0.05, 0.4, grain);
  let q = vec2f(x * 1.1, (z + walked()) * 0.9);
  let row = floor(q.y);
  let tile = vec2f(fract(q.x + 0.5 * (row - 2.0 * floor(row * 0.5))), fract(q.y));
  let gap = smoothstep(0.0, 0.05, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)));
  let stone = 0.55 + 0.35 * noise(q * 5.0) * detail + 0.1 * rand(i32(floor(q.x + 0.5 * row)), i32(row));
  let near = exp(-(WIDE - min(abs(x), WIDE)) * 0.95);
  let pool = 0.6 + 0.4 * sin((z + walked() - POST) / STALL * TAU);
  let wet = mix(0.16, 0.75, raining());
  var col = vec3f(0.15, 0.105, 0.09) * stone * mix(1.0, mix(0.55, 1.0, gap), detail);
  col *= WARM * (0.35 + 1.5 * near * (0.7 + 0.3 * pool)) * (0.85 + 0.25 * uniforms.sound.x) + vec3f(0.06, 0.07, 0.14) + lit_by() * 3.2;
  let gleam = noise(vec2f(x * 7.0, (z + walked()) * 0.8)) * noise(vec2f(x * 1.7, (z + walked()) * 2.2));
  let streak = exp(-pow((x - uniforms.light.w * z * 0.28) * 0.5, 2.0));
  col += (0.12 + wet) * gleam * (lit_by() * (0.4 + 1.3 * streak) + WARM * near * 0.7);
  let mist = 1.0 - exp(-z * 0.045);
  return mix(col, vec3f(0.17, 0.078, 0.045) + uniforms.light.rgb * 0.1, mist * 0.8);
}

// The place of a person among those in the street, 0 the farthest. Each street has its own people.
fn slot(id: i32) -> i32 {
  return id - (id / 15) * 15;
}

// How far their umbrella is open. Each opens at a time of its own as the rain comes.
// Nobody has one with a child on the shoulders.
fn sheltered(id: i32, kind: f32) -> f32 {
  if (kind > 0.62 && kind < 0.7) {
    return 1.0;
  }
  if (own(id, 45) > 0.62 || (kind > 0.82 && slot(id) > 2 && slot(id) < 11)) {
    return 0.0;
  }
  let from_ = 0.2 + 0.6 * own(id, 49);
  return smoothstep(from_, from_ + 0.1, raining());
}

// Someone who walks past or stands and looks up, in meters from their feet.
// view.x goes from the side, 0, to the front, 1. view.y is 0 in the middle of a turn, where left and right change.
fn someone(q: vec2f, id: i32, walk: f32, view: vec2f) -> f32 {
  let kind = own(id, 41);
  let step_ = mix(sin(walk), 0.0, view.x);
  let lift = abs(cos(walk)) * 0.028 * mix(1.0, 0.0, view.x);
  let p = vec2f(q.x, q.y - lift);
  var d = 9.0;
  for (var i = 0; i < 2; i++) {
    let s = f32(i) * 2.0 - 1.0;
    let swing = mix(sin(walk + f32(i) * 3.14159) * 0.36, 0.0, view.x);
    // The knee gives a little under the weight, and bends far as the leg comes forward.
    let bend = mix(0.1 + max(0.0, cos(walk + f32(i) * 3.14159 - 0.35)) * 1.05, 0.0, view.x);
    let hip = vec2f(mix(0.0, s * 0.085, view.x), 0.84);
    let knee = hip + vec2f(sin(swing), -cos(swing)) * 0.42;
    let foot = knee + vec2f(sin(swing - bend), -cos(swing - bend)) * 0.41;
    d = min(d, line(p, hip, knee) - 0.072);
    d = min(d, line(p, knee, foot) - 0.05);
    d = min(d, line(p, foot, foot + vec2f(mix(0.1, s * 0.03, view.x), -0.012)) - 0.034);
    let reach = mix(-swing * 0.85, s * 0.1, view.x);
    let shoulder = vec2f(mix(0.0, s * 0.145, view.x), mix(1.28, 1.25, view.x));
    let elbow = shoulder + vec2f(sin(reach), -cos(reach)) * 0.27;
    var hand = elbow + vec2f(sin(reach + 0.45), -cos(reach + 0.45)) * 0.24;
    if (i == 1 && kind > 0.3 && kind < 0.55) {
      // A round fan, waved before the face.
      hand = vec2f(0.27 * view.y, 1.27 + 0.03 * sin(uniforms.now.x * 6.0 + f32(id)));
    }
    // The slope from the neck, so that the arm hangs from a shoulder.
    d = min(d, line(p, vec2f(0.0, 1.33), shoulder) - 0.045);
    d = min(d, line(p, shoulder, elbow) - 0.05);
    d = min(d, line(p, elbow, hand) - 0.042);
  }
  // The trunk: hips, a waist, and shoulders that fall off to the arms.
  let rise = clamp((p.y - 0.86) / 0.5, 0.0, 1.0);
  let girth = mix(0.125, 0.165, view.x) * (1.0 - 0.16 * sin(rise * 3.0) * step(0.62, kind)) * (1.0 - smoothstep(0.7, 1.0, rise) * 0.72);
  d = soft(d, max(abs(p.x - 0.012 * rise) - girth, max(0.86 - p.y, p.y - 1.4)) - 0.012, 0.05);
  if (kind < 0.62) {
    // A yukata falls straight and follows the step.
    let v = clamp((p.y - 0.2) / 0.85, 0.0, 1.0);
    let half = mix(0.2 + abs(step_) * 0.11, 0.155, v);
    let skirt = max(abs(p.x - step_ * 0.03 * (1.0 - v)) - half, max(0.2 - p.y, p.y - 1.05));
    d = soft(d, skirt, 0.05);
    // Wide sleeves hang from the arms and swing after them.
    for (var i = 0; i < 2; i++) {
      let s = f32(i) * 2.0 - 1.0;
      let arm = vec2f(mix(s * step_ * 0.1, s * 0.15, view.x), 1.27);
      let c = p - arm;
      let drop = clamp(-c.y / 0.38, 0.0, 1.0);
      let out = mix(s * step_ * 0.09, s * 0.09, view.x) * drop;
      d = soft(d, max(abs(c.x - out) - 0.025 - 0.07 * drop, abs(c.y + 0.19) - 0.19) - 0.012, 0.045);
    }
  }
  let head = vec2f(0.03 * view.y, 1.53);
  d = min(d, line(p, vec2f(0.005, 1.33), head) - 0.04);
  d = min(d, length((p - head) * vec2f(1.12, 0.9)) - 0.1);
  // A nose and a chin, for who walks past.
  d = mix(soft(d, line(p, head + vec2f(0.05, -0.065), head + vec2f(0.082, -0.03)) - 0.02, 0.03), d, view.x);
  if (kind < 0.3) {
    d = min(d, length(p - head - vec2f(-0.075 * view.y, 0.095)) - 0.062);
  }
  if (kind > 0.82 && slot(id) > 2 && slot(id) < 11) {
    // A child on the shoulders, with a balloon now and then.
    let c = p - vec2f(-0.05 * view.y, 1.47);
    d = soft(d, line(c, vec2f(0.0, 0.06), vec2f(0.03, 0.27)) - 0.085, 0.05);
    d = soft(d, length((c - vec2f(0.05, 0.44)) * vec2f(1.05, 0.95)) - 0.088, 0.03);
    d = min(d, line(c, vec2f(0.05, 0.0), vec2f(0.17, -0.17)) - 0.036);
    d = min(d, line(c, vec2f(0.17, -0.17), vec2f(0.15, -0.36)) - 0.03);
    d = min(d, line(c, vec2f(0.05, 0.25), vec2f(0.2, 0.36 + 0.05 * sin(uniforms.now.x * 2.2))) - 0.027);
  }
  let open = sheltered(id, kind);
  if (open > 0.0) {
    d = min(d, line(p, vec2f(0.07 * view.y, 1.1), vec2f(0.07 * view.y, 1.1 + open)) - 0.012);
  }
  return d;
}

fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  // One point of the picture as it is drawn, which may be coarser than the screen.
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  let t = uniforms.now.x;
  let eye = uniforms.other.w;
  let p = vec2f((uv.x - 0.5) * aspect, HORIZON - uv.y);
  let flash = lit_by();

  let wall = stalls(p, eye, px);
  // The gate ahead, and during the walk through it also the next one.
  let number = i32(floor(walked() / STREET + 0.0001));
  let ahead = f32(number) * STREET + GATE - walked();
  var col: vec3f;
  var depth = 60.0;
  if (p.y > 0.0) {
    col = vec3f(0.0);
    if (wall.solid < 0.999) {
      col = far_away(p, sky(p, aspect, px), px);
    }
  } else {
    col = ground(p, eye, px);
  }
  var front = 60.0;
  if (wall.solid < 0.999) {
    if (ahead < GATE - 0.01) {
      let next = gate(p, number + 1, ahead + STREET, eye, px);
      col = mix(col, next.rgb, next.a * (1.0 - smoothstep(GATE - 12.0, GATE, ahead)));
      front = select(front, ahead + STREET, next.a > 0.5);
    }
    if (ahead > 20.0) {
      let end = gate(p, number, ahead, eye, px);
      col = mix(col, end.rgb, end.a);
      front = select(front, ahead, end.a > 0.5);
    }
  }
  col = mix(col, wall.color, wall.solid);
  if (wall.solid > 0.5) {
    depth = wall.depth;
  }
  col += wall.glow;
  if (ahead <= 20.0 && ahead > 0.6 && ahead < depth) {
    let end = gate(p, number, ahead, eye, px);
    col = mix(col, end.rgb, end.a);
    front = select(front, ahead, end.a > 0.5);
  }
  depth = min(depth, front);
  // The end of the street lies in the haze of all its lights.
  col += vec3f(0.23, 0.1, 0.045) * exp(-length(p * vec2f(1.3, 4.0)) * 5.0) * (0.8 + 0.35 * uniforms.sound.x);

  // Paper lanterns on ropes across the street, from far to near. Each rope hangs between two
  // posts of the stalls: one from the edges of the roofs, the next from bamboo poles behind them.
  for (var n_ = 7; n_ >= -1; n_--) {
    let k = n_ + i32(floor(walked() / STALL + 0.0001));
    let z = POST + f32(k) * STALL - walked();
    // No stall stands beside a gate, so nothing hangs there.
    if (z < 0.6 || z > front || k - (k / 14) * 14 == 8) {
      continue;
    }
    // The farthest comes out of the dark, and the nearest goes up over the head.
    let there = 1.0 - smoothstep(19.4, 23.0, z);
    let lift = max(4.2 - z, 0.0) * 0.5;
    let high = (k & 1) != 0;
    let end = vec2f(select(WIDE - 0.02, WIDE + 0.1, high), select(2.74, 3.42, high) + lift);
    let q = vec2f(p.x * z / FOCAL + eye, p.y * z / FOCAL + EYE);
    if (abs(q.x) > end.x + 0.5 || q.y < 1.6 || q.y > end.y + 0.4) {
      continue;
    }
    let grain = px * z / FOCAL;
    if (high) {
      // Bamboo with its knots, lit by the lanterns beside it.
      let pole = box(vec2f(abs(q.x) - end.x - 0.03, q.y - end.y + 0.22), vec2f(0.034, 0.44));
      let joint = smoothstep(0.1, 0.04, abs(fract(q.y * 3.2) - 0.5));
      let round_ = 0.55 + 0.45 * clamp((end.x + 0.04 - abs(q.x)) / 0.05, -1.0, 1.0);
      let cane = vec3f(0.62, 0.42, 0.16) * (0.22 + 0.7 * round_) * (1.0 - 0.55 * joint) * (0.8 + 0.3 * uniforms.sound.x) + flash * 0.15;
      col = mix(col, cane, cover(pole, grain) * step(2.72, q.y) * there);
    }
    // It hangs by its weight. The wind moves the middle, and the ends hold.
    let slack = select(0.42, 0.56, high) + 0.06 * own(k, 80) + 0.02 * sin(t * 0.8 + f32(k));
    let across = min(abs(q.x) / end.x, 1.0);
    let rope = cover(max(abs(q.y - end.y + slack * (1.0 - across * across)) - 0.011, abs(q.x) - end.x), grain) * there;
    col = mix(col, vec3f(0.1, 0.055, 0.03) + flash * 0.05, rope * 0.9);
    // Wound around the post, with the knot in front and an end that hangs down.
    let bound = vec2f(abs(q.x) - end.x, q.y - end.y);
    let knot = min(box(bound, vec2f(0.05, 0.042)), line(bound, vec2f(-0.03, 0.0), vec2f(-0.05, -0.16)) - 0.012);
    let wound = 0.6 + 0.4 * sin(bound.y * 190.0) * (1.0 - smoothstep(0.004, 0.015, grain));
    col = mix(col, vec3f(0.72, 0.5, 0.25) * wound * 0.62, cover(knot, grain) * there);
    let every = 0.74;
    let n = floor(q.x / every + 0.5);
    let id = i32(n) + k * 37;
    if (abs(n) > 4.0) {
      continue;
    }
    let hang = end.y - slack * (1.0 - n * n * every * every / (end.x * end.x));
    let sway = (0.07 + 0.1 * uniforms.sound.x) * sin(t * (0.9 + 0.4 * own(id, 81)) + own(id, 82) * TAU);
    var l = q - vec2f(n * every, hang);
    l = vec2f(l.x + l.y * sway, l.y + 0.235);
    let shape = length(l * vec2f(1.22, 1.0)) - 0.185;
    let breathe = 0.72 + 0.5 * uniforms.sound.x + 0.06 * sin(t * 3.0 + f32(id));
    let red = step(own(id, 83), 0.58);
    let paper = mix(vec3f(1.0, 0.66, 0.3), vec3f(1.0, 0.16, 0.05), red);
    let ribs = 0.86 + 0.14 * cos(l.y * 120.0) * (1.0 - smoothstep(0.004, 0.02, grain));
    let inner = 0.5 + 1.9 * exp(-dot(l + vec2f(0.0, 0.03), l + vec2f(0.0, 0.03)) * 42.0);
    let lit = paper * inner * ribs * breathe * exp(-z * 0.025);
    col += there * paper * exp(-max(shape, 0.0) * 11.0) * 0.17 * breathe * (1.0 - smoothstep(0.12, 0.36, abs(l.x))) * (1.0 - smoothstep(0.2, 0.5, abs(l.y)));
    col = mix(col, lit, cover(shape, grain * 1.2) * there);
    let caps = box(vec2f(l.x, abs(l.y) - 0.185), vec2f(0.07, 0.02));
    col = mix(col, vec3f(0.03, 0.015, 0.015), cover(caps, grain) * there);
  }

  // Steam from the stalls that cook.
  var steam = 0.0;
  let where_ = exp(-abs(abs(p.x) - 0.42) * 6.0) * smoothstep(-0.12, 0.08, p.y) * (1.0 - smoothstep(0.1, 0.42, p.y));
  if (where_ > 0.02) {
    steam = clouds(vec2f(p.x * 5.0 + sin(t * 0.3), p.y * 4.0 - t * 0.22)) * clouds(p * 9.0 - vec2f(t * 0.05, t * 0.4));
  }
  col += steam * where_ * (1.0 + 1.1 * (1.0 - smoothstep(0.1, 0.5, uniforms.now.w))) * (WARM * 0.6 + flash * 0.45);

  // The people, the far ones first. The nearest are out of focus.
  // On the walk they pass by, and the people of the next street come from afar behind the others.
  let street = i32(floor(walked() / STREET + 0.0001));
  let gone = walked() - f32(street) * STREET;
  var passed = 15;
  if (gone > 0.01) {
    for (var n = 14; n >= 0; n--) {
      if (15.0 * exp(-1.952 * f32(n) / 14.0) + own(n + street * 15, 30) * 0.25 - gone >= 0.6) {
        break;
      }
      passed = n;
    }
  }
  for (var n = 0; n < 15; n++) {
    let place_ = (passed + n) % 15;
    let new_ = place_ >= passed;
    let i = place_ + (street + select(0, 1, new_)) * 15;
    let home = 15.0 * exp(-1.952 * f32(place_) / 14.0) + own(i, 30) * 0.25;
    let z = home - gone + select(0.0, STREET, new_);
    // Nobody is over 2.5 m, umbrella and child included.
    if (z > depth || p.y * z > 1.1 * FOCAL || p.y * z < -1.75 * FOCAL) {
      continue;
    }
    let tall = 0.9 + 0.17 * own(i, 31) - 0.3 * step(0.86, own(i, 32));
    let scale = z / FOCAL;
    let y = (p.y * scale + EYE) / tall;
    if (y < -0.1 || y > 2.6) {
      continue;
    }
    let stands = own(i, 33) < 0.34 && place_ < 11;
    let half = min(WIDE - 0.55, aspect * 0.5 * home / FOCAL + 0.9);
    let pace = (0.55 + 0.5 * own(i, 34)) * tall;
    var way = select(-1.0, 1.0, own(i, 35) < 0.5);
    var view = vec2f(select(0.0, 1.0, stands), 1.0);
    var x = (own(i, 36) * 1.7 - 0.85) * min(WIDE, half * 0.8);
    if (!stands) {
      // At the stalls, or outside the picture, they turn round and walk back.
      let trip = fract(own(i, 36) + own(i, 35) + t * pace / (4.0 * half));
      way = select(-1.0, 1.0, trip < 0.5);
      x = (1.0 - abs(trip * 4.0 - 2.0)) * half;
      // Their side goes over into their front, and there they change the way.
      let turned = 1.0 - smoothstep(0.0, 0.3, half - abs(x));
      view = vec2f(turned, 1.0 - turned);
    }
    // Nobody is walked into: who is near steps aside.
    if (gone > 0.01) {
      x = mix(x, select(-2.0, 2.0, own(i, 50) < 0.5), 1.0 - smoothstep(0.9, 2.1, z));
    }
    var q = vec2f((p.x * scale + eye - x) * way / tall, y);
    if (abs(q.x) > 0.85) {
      continue;
    }
    q.y += uniforms.sound.w * 0.035 * own(i, 37);
    if (stands) {
      q.x += 0.02 * sin(t * 0.8 + f32(i)) * q.y;
    }
    let blur = px * scale * 1.1 + 0.035 * smoothstep(3.0, 2.0, z) + 0.008 * smoothstep(4.0, 2.6, z);
    // Everyone has a step of their own length, and takes as many as the way needs, so that the feet stay where they stand.
    let stride = 0.58 + 0.2 * own(i, 39);
    let walk = t * pace / tall / stride * 3.14159 + own(i, 38) * TAU;
    let d = someone(q, i, walk, view);
    // A round fan of paper on a bamboo handle.
    let kind = own(i, 41);
    var fan = 0.0;
    var paper = vec3f(0.0);
    if (kind > 0.3 && kind < 0.55) {
      let f = q - vec2f(0.29 * view.y, 1.4 + 0.03 * sin(t * 6.0 + f32(i)));
      let lean = vec2f(f.x + f.y * 0.25, f.y);
      let leaf = length(lean * vec2f(0.95, 1.05)) - 0.115;
      let grip = line(lean, vec2f(0.0, -0.1), vec2f(0.0, -0.22)) - 0.01;
      fan = cover(min(leaf, grip), blur);
      let from_grip = atan2(lean.x, lean.y + 0.13);
      let ribs = 0.82 + 0.18 * cos(from_grip * 26.0);
      let sun = smoothstep(0.052, 0.046, length(lean - vec2f(0.0, 0.015)));
      paper = mix(vec3f(0.93, 0.86, 0.72), mix(vec3f(0.85, 0.12, 0.08), uniforms.other.rgb, step(0.5, own(i, 44))), sun);
      paper = mix(vec3f(0.42, 0.28, 0.14), paper * ribs, step(leaf, 0.0));
      paper *= WARM * (0.42 + 0.4 * clamp(abs(x) / WIDE, 0.0, 1.0)) + vec3f(0.05) + flash * 0.8;
    }
    // An umbrella of oiled paper on bamboo ribs. The lanterns shine through it.
    var roof = 0.0;
    var oiled = vec3f(0.0);
    let open = sheltered(i, kind);
    if (open > 0.02) {
      var c = q - vec2f(0.07 * view.y, 1.74 + abs(cos(walk)) * 0.028 * (1.0 - view.x));
      // It opens from the shaft outwards.
      c = vec2f(c.x / open, c.y / mix(1.6, 1.0, open));
      let high = clamp(c.y / 0.34, 0.0, 1.0);
      let reach = 0.56 * sqrt(max(1.0 - high * high, 0.0004));
      let turn = asin(clamp(c.x / reach, -1.0, 1.0)) * 4.5;
      // Between two ribs the edge hangs in a small arc.
      let edge = -0.012 - 0.022 * abs(cos(turn));
      roof = cover(max((length(vec2f(c.x, max(c.y, 0.0) * 1.65)) - 0.56) * 0.8, edge - c.y), blur) * min(1.0, open * 6.0);
      let rib = 1.0 - smoothstep(0.05, 0.05 + 0.12 + blur * 5.0, abs(cos(turn)));
      let far = length(c * vec2f(1.0, 1.65)) / 0.56;
      let dye = mix(vec3f(0.62, 0.07, 0.05), mix(uniforms.cloth.rgb * 0.8, vec3f(0.3, 0.1, 0.42), step(0.5, own(i, 48))), step(0.4, own(i, 47)));
      // The pale ring that such umbrellas carry, and the dark cap on top.
      let ring = smoothstep(0.5, 0.5 + 0.03 + blur, high) * (1.0 - smoothstep(0.74, 0.77 + blur, high));
      oiled = mix(dye, vec3f(0.88, 0.76, 0.56), ring * 0.85);
      oiled = mix(oiled, vec3f(0.07, 0.035, 0.025), max(rib * 0.6, smoothstep(0.93, 0.97, high)));
      let through = clamp(0.35 + 0.65 * c.x * way * sign(x + 0.001) / 0.56, 0.0, 1.0) * clamp(abs(x) / WIDE, 0.25, 1.0);
      oiled *= WARM * (0.3 + 0.9 * through + 0.35 * (1.0 - far)) * (0.85 + 0.25 * uniforms.sound.x) + vec3f(0.04) + flash * (0.5 + 0.8 * high);
    }
    let shape = cover(d, blur) * (1.0 - smoothstep(26.0, 32.0, z));
    if (shape <= 0.0 && fan <= 0.0 && roof <= 0.0) {
      let under = length(vec2f(q.x * 1.6, (q.y + 0.01) * 7.0));
      col *= 1.0 - 0.45 * exp(-under * under * 5.0) * step(p.y, 0.0);
      continue;
    }
    let outer = clamp(abs(x) / WIDE, 0.0, 1.0);
    // Light catches the edge that faces it: the stalls beside, the sky above.
    var rim = smoothstep(-0.028 - blur, 0.004, d) * (1.0 - 9.0 * max(blur - 0.012, 0.0));
    var faces = vec2f(0.0, 1.0);
    if (rim > 0.01) {
      faces = clamp(vec2f((someone(q + vec2f(0.012, 0.0), i, walk, view) - d) * way, someone(q + vec2f(0.0, 0.012), i, walk, view) - d) / 0.012, vec2f(-1.0), vec2f(1.0));
    }
    let toward = clamp(faces.x * sign(x + 0.001) * 0.9 + 0.12, 0.0, 1.0);
    let robe = mix(vec3f(0.1, 0.11, 0.22), mix(uniforms.cloth.rgb, vec3f(0.5, 0.14, 0.12), own(i, 40)), own(i, 39)) * 0.11;
    let fold = 0.8 + 0.2 * sin(q.x * 60.0 + q.y * 14.0);
    var skin = robe * fold * (0.5 + 0.6 * outer) + vec3f(0.008, 0.006, 0.013);
    if (kind < 0.62) {
      // The sash of the yukata, in a color of its own.
      let sash = cover(abs(q.y - 1.03) - 0.06, blur);
      let dye = mix(vec3f(0.75, 0.5, 0.16), mix(vec3f(0.6, 0.1, 0.12), uniforms.other.rgb, step(0.6, own(i, 46))), step(0.4, own(i, 46)));
      skin = mix(skin, dye * (0.1 + 0.14 * outer) + dye * flash * 0.3, sash);
    }
    skin += WARM * rim * (toward * toward * (0.35 + 0.6 * outer) + 0.03) * (0.8 + 0.3 * uniforms.sound.x);
    let above = clamp(faces.y * 0.85 + faces.x * clamp(uniforms.light.w * 1.6 - x * 0.15, -0.6, 0.6) + 0.05, 0.0, 1.0);
    skin += flash * (rim * above * 1.5 + robe * 2.6 + 0.014);
    skin = mix(skin, vec3f(0.17, 0.078, 0.045), (1.0 - exp(-z * 0.045)) * 0.7);
    col = mix(col, skin, shape);
    col = mix(col, oiled, roof);
    col = mix(col, paper, fan);
  }

  // Fireflies when little happens.
  let still = 1.0 - smoothstep(0.1, 0.4, uniforms.now.w);
  if (still > 0.0 && falling() < 0.9) {
    for (var i = 0; i < 20; i++) {
      let h = own(i, 60);
      let at = vec2f((own(i, 61) - 0.5) * aspect + 0.07 * sin(t * (0.21 + h * 0.2) + h * 30.0),
        0.26 * own(i, 62) - 0.06 + 0.05 * sin(t * (0.31 + h * 0.17) + h * 60.0));
      let blink = pow(0.5 + 0.5 * sin(t * (0.8 + h) + h * 90.0), 3.0);
      col += vec3f(0.72, 1.0, 0.36) * still * blink * (1.0 - falling()) * (exp(-distance(p, at) / (px * 2.6)) + 0.12 * exp(-distance(p, at) * 42.0));
    }
  }
  // Rain, or snow in the winter.
  if (falling() > 0.01) {
    let snow = uniforms.place.z < 0.0;
    for (var i = 0; i < 3; i++) {
      let k = f32(i);
      let grid = select(vec2f(52.0 - 12.0 * k, 5.0), vec2f(15.0 - 3.5 * k, 15.0 - 3.5 * k), snow);
      var q = p * grid;
      q.y += t * select(8.5 + 2.0 * k, 0.8 + 0.35 * k, snow);
      q.x += select(p.y * 3.0, sin(t * 0.4 + p.y * 5.0 + k) * 0.5, snow);
      let c = floor(q);
      let h = rand(i32(c.x) + i * 57, i32(c.y));
      let f = fract(q) - vec2f(0.2 + 0.6 * h, 0.5);
      let drop = select(exp(-abs(f.x) * 14.0) * smoothstep(0.42, 0.0, abs(f.y)) * 0.1,
        exp(-dot(f, f) * (120.0 - 26.0 * k)) * 0.5, snow);
      col += smoothstep(1.0 - 0.48 * falling() - 0.02, 1.0 - 0.48 * falling(), rand(i32(c.y) + 7, i32(c.x) + i)) * drop * (vec3f(0.34, 0.36, 0.44) + flash * 1.1 + WARM * 0.35 * smoothstep(0.35, 0.0, p.y));
    }
  }

  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.62;
  col = 1.0 - exp(-col * 1.5);
  col += (rand(i32(uv.x * nsh.size.x * nsh.scale), i32(uv.y * nsh.size.y * nsh.scale)) - 0.5) / 255.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
