/**
 * A frozen lake in the north. The curtains of light hang in the air as they do
 * in the sky: each look goes through many heights of them. The ice shows all
 * that stands above it a second time.
 */
export const auroraShader = /* wgsl */ `
struct Uniforms {
  melody: array<vec4f, 8>,
  now: vec4f,
  sound: vec4f,
  sky: vec4f,
  fox: vec4f,
  elk: vec4f,
  star: vec4f,
  low: vec4f,
  mid: vec4f,
  top: vec4f,
};

const SHORE = -0.17;
const STEPS = 18;

fn rand(a: i32, b: i32) -> f32 {
  var n = bitcast<u32>(a) * 1597334677u ^ (bitcast<u32>(b) + 71u) * 3812015801u;
  n = (n ^ (n >> 15u)) * 2246822519u;
  return f32((n ^ (n >> 13u)) >> 8u) / 16777215.0;
}
fn noise(p: vec2f) -> f32 {
  let c = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand(c.x, c.y), rand(c.x + 1, c.y), s.x),
    mix(rand(c.x, c.y + 1), rand(c.x + 1, c.y + 1), s.x), s.y);
}
fn cloud(p: vec2f) -> f32 {
  return noise(p) * 0.55 + noise(p * 2.1 + 7.3) * 0.29 + noise(p * 4.3 + 3.1) * 0.16;
}
fn cover(d: f32, soft: f32) -> f32 {
  return 1.0 - smoothstep(-soft, soft, d);
}
fn join(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
fn limb(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let d = b - a;
  let u = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0.0, 1.0);
  return length(p - a - d * u) - mix(ra, rb, u);
}

// What the melody did at a place across the picture. New notes come in at the right.
fn tune(x: f32) -> f32 {
  let at = clamp(x, 0.0, 1.0) * 31.0;
  let i = i32(floor(at));
  let j = min(i + 1, 31);
  let f = fract(at);
  return mix(uniforms.melody[i / 4][i % 4], uniforms.melody[j / 4][j % 4], f * f * (3.0 - 2.0 * f));
}

// How thick the light is over a place of the land, seen from above. Three long
// curtains lie one behind the other. Each wanders and has folds of its own.
fn folds(q: vec2f) -> f32 {
  let f = uniforms.sky.x;
  let lively = uniforms.sky.z;
  var sum = 0.0;
  for (var k = 0; k < 3; k++) {
    let n = f32(k);
    let way = f * (0.05 + 0.016 * n);
    // Its line across the land: long bows, folds, and small curls when much goes on.
    let bow = (noise(vec2f(q.x * 0.2 + way + n * 17.0, n * 3.0 + f * 0.021)) - 0.5) * (3.4 + 1.2 * n);
    let fold = (noise(vec2f(q.x * 0.75 - way * 2.2 + n * 9.0, f * 0.07 + n * 5.0)) - 0.5) * (1.5 + 0.7 * lively);
    let curl = sin(q.x * 3.1 + f * 0.5 + 2.6 * fold + n * 2.0) * (0.07 + 0.16 * lively);
    let d = q.y - (2.5 + 2.35 * n + bow + fold + curl);
    let line = exp(-d * d * (13.0 - 3.0 * n)) + 0.2 * exp(-abs(d) * 1.9);
    // Between the curtains there is only their glow.
    if (line < 0.035) {
      sum += line * 0.7;
      continue;
    }
    // It is never everywhere the same, and never gone.
    let part = 0.3 + 0.95 * smoothstep(0.25, 0.75, noise(vec2f(q.x * 0.31 - way * 1.5 + n * 31.0, f * 0.035 + n * 7.0)));
    // Fine rays stand beside each other and run along it.
    let fine = noise(vec2f(q.x * 6.5 + f * (0.45 + 0.2 * n), n * 11.0)) * 0.6 + noise(vec2f(q.x * 17.0 - f * 0.9, n * 13.0 + 4.0)) * 0.4;
    let rays = mix(1.0, 0.18 + 2.3 * fine * fine, 0.45 + 0.5 * lively);
    sum += line * part * rays * (1.0 - 0.2 * n);
  }
  return sum;
}

fn aurora(p: vec2f, grain: f32) -> vec3f {
  let e = p.y - SHORE;
  if (e <= 0.004) {
    return vec3f(0.0);
  }
  let look = vec3f(p.x, e * 1.05 + 0.03, 1.05);
  var sum = vec3f(0.0);
  var last = 0.0;
  for (var i = 0; i < STEPS; i++) {
    let u = (f32(i) + grain) / f32(STEPS);
    let high = 1.0 + 1.5 * u * u + 0.35 * u;
    let at = look * (high / look.y);
    if (at.z > 20.0) {
      continue;
    }
    let much = folds(vec2f(at.x, at.z));
    // Two in a row are taken together, so that no steps show.
    let here = mix(much, last, 0.4);
    last = much;
    // A sharp lower edge, and above it a long way out.
    let fall = smoothstep(0.0, 0.06, u) * exp(-u * max(3.5 - 1.5 * uniforms.sky.y, 1.3));
    var hue = mix(uniforms.low.rgb, uniforms.mid.rgb, smoothstep(0.16, 0.5, u));
    hue = mix(hue, uniforms.top.rgb, smoothstep(0.42, 0.9, u));
    // The hem glows in another color when much goes on.
    hue = mix(hue, uniforms.top.rgb * 1.1, (1.0 - smoothstep(0.0, 0.12, u)) * uniforms.sky.z * 0.7);
    sum += hue * here * fall * exp(-at.z * 0.085);
  }
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let heard = tune(p.x / aspect + 0.5);
  return sum * (4.6 / f32(STEPS)) * uniforms.sky.y * (0.62 + 0.6 * heard + 0.35 * uniforms.sound.x);
}

fn stars(p: vec2f, px: f32) -> vec3f {
  let turn = uniforms.now.x * 0.0011;
  let c = p - vec2f(0.12, 0.75);
  let q = vec2f(c.x * cos(turn) - c.y * sin(turn), c.x * sin(turn) + c.y * cos(turn));
  var out = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    let g = q * (26.0 + 22.0 * f32(k)) + 40.0 * f32(k);
    let cell = vec2i(floor(g));
    let h = rand(cell.x, cell.y + k * 57);
    if (h < 0.42) {
      let spot = vec2f(0.2) + 0.6 * vec2f(rand(cell.x + 9, cell.y), rand(cell.x, cell.y + 9 + k));
      let d = length(g - vec2f(cell) - spot) / (26.0 + 22.0 * f32(k));
      let big = pow(rand(cell.y, cell.x + k * 31), 7.0);
      let size = 0.0007 + 0.0011 * big + px * 0.3;
      let shine = (0.11 + 1.25 * big) * (0.75 + 0.25 * sin(uniforms.now.x * (1.0 + 3.0 * h) + h * 90.0));
      out += mix(vec3f(0.7, 0.82, 1.0), vec3f(1.0, 0.86, 0.7), h * h * 1.6) * shine * exp(-d * d / (size * size));
    }
  }
  // The pale band of far stars.
  let band = dot(q, normalize(vec2f(0.62, 0.78))) + 0.42;
  out += vec3f(0.05, 0.06, 0.1) * exp(-band * band * 22.0) * cloud(q * 7.0) * 1.1;
  return out;
}

fn ridge(x: f32) -> f32 {
  return 0.055 + 0.1 * noise(vec2f(x * 2.3 + 4.0, 1.0)) + 0.045 * noise(vec2f(x * 6.1, 2.0)) + 0.014 * noise(vec2f(x * 19.0, 3.0));
}

// A row of pines: each cell of the row holds one.
fn pines(p: vec2f, count: f32, tall: f32, key: i32, soft: f32) -> vec2f {
  var best = 0.0;
  var snow = 0.0;
  let c = floor(p.x * count);
  for (var k = -1; k <= 1; k++) {
    let i = i32(c) + k;
    let h = rand(i, key);
    let x = (f32(i) + 0.2 + 0.6 * rand(i, key + 5)) / count;
    let high = tall * (0.45 + 0.55 * h);
    let u = (p.y - SHORE) / high;
    if (u < -0.05 || u > 1.0) {
      continue;
    }
    // Branches in layers, which hang down.
    let layer = u * 11.0 + abs(p.x - x) / high * 5.0;
    let saw = fract(layer);
    let w = high * 0.24 * (1.0 - u) * (0.55 + 0.6 * (1.0 - saw)) + 0.0005;
    let hit = cover(abs(p.x - x) - w, soft);
    if (hit > best) {
      snow = smoothstep(0.62, 0.95, saw) * (0.4 + 0.6 * h);
    }
    best = max(best, hit);
  }
  return vec2f(best, snow);
}

// The cabin of logs, with snow on its roof.
fn cabin(col: vec3f, p0: vec2f, x: f32, soft: f32) -> vec3f {
  let p = (p0 - vec2f(x, SHORE)) / 0.115;
  if (abs(p.x) > 1.5 || p.y > 1.8 || p.y < -0.02) {
    return col;
  }
  let s = soft / 0.115;
  let warm = vec3f(1.0, 0.6, 0.24) * (1.0 + 0.1 * noise(vec2f(uniforms.now.x * 2.3, 1.0)) + 0.3 * uniforms.sound.x);
  let light = uniforms.sky.y * (uniforms.low.rgb * 0.6 + uniforms.mid.rgb * 0.4);
  var out = col;
  // Chimney.
  let pipe = cover(max(abs(p.x - 0.42) - 0.085, abs(p.y - 0.95) - 0.27), s);
  out = mix(out, vec3f(0.045, 0.042, 0.05) + light * 0.03, pipe);
  out = mix(out, vec3f(0.3, 0.36, 0.46) * 0.5 + light * 0.22, cover(max(abs(p.x - 0.42) - 0.105, abs(p.y - 1.23) - 0.03), s));
  // The wall under the roof.
  let roof = 1.06 - 0.62 * abs(p.x);
  let wall = cover(max(abs(p.x) - 0.78, p.y - roof), s);
  let log = 0.55 + 0.45 * sin(p.y * 52.0);
  out = mix(out, vec3f(0.055, 0.036, 0.028) * (0.5 + 0.7 * log) + light * 0.028 * log, wall);
  // The window, its cross, and the light that falls out.
  let w = p - vec2f(-0.26, 0.36);
  let pane = max(abs(w.x) - 0.17, abs(w.y) - 0.15);
  let bars = min(abs(w.x), abs(w.y)) - 0.014;
  let fire = 0.82 + 0.18 * noise(vec2f(uniforms.now.x * 5.0, 3.0));
  out = mix(out, warm * (1.15 - 1.5 * w.y) * fire * 1.25, cover(pane, s) * (1.0 - cover(bars, s)));
  let gap = p - vec2f(0.34, 0.27);
  out = mix(out, vec3f(0.03, 0.02, 0.016), cover(max(abs(gap.x) - 0.15, abs(gap.y) - 0.27), s));
  out = mix(out, warm * 0.55, cover(max(abs(gap.x) - 0.055, abs(gap.y - 0.12) - 0.05), s));
  out += warm * 0.1 * exp(-max(pane, 0.0) * 4.2) * (0.35 + wall);
  // Snow on the roof, thick and round, with icicles.
  let lie = p.y - roof + 0.02 * sin(p.x * 7.0);
  let drop = 0.05 * pow(abs(sin(p.x * 19.0)), 6.0) * step(abs(p.x), 0.96);
  let snow = cover(max(abs(p.x) - 0.98, max(lie - 0.14, -lie - drop)), s);
  let lit = vec3f(0.12, 0.17, 0.29) * (0.55 + 3.0 * clamp(lie, 0.0, 0.14)) + light * (0.12 + 2.2 * clamp(lie, 0.0, 0.14));
  return mix(out, lit, snow);
}

fn smoke(p0: vec2f, x: f32) -> f32 {
  let q = p0 - vec2f(x + 0.048, SHORE + 0.146);
  if (q.y < 0.0 || q.y > 0.42) {
    return 0.0;
  }
  let t = uniforms.now.x;
  let lean = 0.1 * q.y + 0.5 * q.y * q.y + 0.028 * sin(q.y * 15.0 - t * 0.55) * smoothstep(0.0, 0.2, q.y);
  let w = 0.006 + 0.1 * q.y;
  let d = (q.x - lean) / w;
  let puff = cloud(vec2f(q.x * 24.0, q.y * 15.0 - t * 0.42));
  return exp(-d * d) * smoothstep(0.24, 0.8, puff) * exp(-q.y * 6.5) * smoothstep(0.0, 0.015, q.y);
}

// An elk far away on the other shore. It lifts its head now and then.
fn elk(p0: vec2f, soft: f32) -> f32 {
  let it = uniforms.elk;
  if (it.w < 0.01) {
    return 0.0;
  }
  var p = (p0 - vec2f(it.x, SHORE + 0.001)) / 0.05;
  p.x *= sign(it.y);
  if (abs(p.x) > 1.4 || p.y > 1.9 || p.y < -0.1) {
    return 0.0;
  }
  let step_ = it.z;
  let up = 0.5 + 0.5 * sin(uniforms.now.x * 0.13);
  var d = limb(p, vec2f(-0.42, 0.75), vec2f(0.36, 0.82), 0.17, 0.2);
  let head = mix(vec2f(0.86, 0.72), vec2f(0.78, 1.22), up);
  d = min(d, limb(p, vec2f(0.4, 0.86), head - vec2f(0.12, 0.0), 0.15, 0.075));
  d = min(d, limb(p, head - vec2f(0.12, 0.0), head + vec2f(0.16, -0.08), 0.075, 0.045));
  for (var k = 0; k < 4; k++) {
    let hind = f32(k / 2);
    let swing = 0.13 * sin(step_ + f32(k % 2) * 3.14 + hind * 1.3);
    let hip = vec2f(mix(0.32, -0.44, hind) + 0.07 * f32(k % 2), 0.66);
    let knee = hip + vec2f(swing * 0.5 - 0.02, -0.34);
    d = min(d, min(limb(p, hip, knee, 0.08, 0.04), limb(p, knee, vec2f(hip.x + swing, 0.02), 0.04, 0.026)));
  }
  let horn = head + vec2f(-0.1, 0.06);
  for (var k = 0; k < 2; k++) {
    let s = f32(k) * 2.0 - 1.0;
    let mid = horn + vec2f(0.1 * s - 0.05, 0.26);
    let tip = mid + vec2f(0.2 * s, 0.16);
    d = min(d, min(limb(p, horn, mid, 0.024, 0.02), limb(p, mid, tip, 0.03, 0.012)));
    d = min(d, min(limb(p, mid, mid + vec2f(0.02 * s, 0.24), 0.02, 0.01), limb(p, horn + (mid - horn) * 0.5, mid + vec2f(0.17 * s, -0.02), 0.018, 0.01)));
  }
  return cover(d, soft / 0.05) * it.w;
}

// All that stands above the ice, which the ice shows once more.
fn above(p: vec2f, wide: f32, px: f32, glow: vec3f, clear: f32) -> vec3f {
  let e = clamp((p.y - SHORE) / 0.67, 0.0, 1.0);
  let light = uniforms.sky.y * (uniforms.low.rgb * 0.62 + uniforms.mid.rgb * 0.38);
  var col = mix(vec3f(0.024, 0.052, 0.105), vec3f(0.004, 0.008, 0.026), pow(e, 0.62));
  col += light * 0.05 * exp(-e * 3.0);
  let hill = p.y - SHORE - ridge(p.x / wide * 0.9);
  if (hill > -px) {
    col += stars(p, px) * clear * smoothstep(0.02, 0.3, e) / (1.0 + dot(glow, vec3f(2.4)));
    col += glow;
    // A star that falls.
    let s = uniforms.star;
    if (s.z > 0.0) {
      let way = vec2f(-0.86, -0.5);
      let d = p - s.xy - way * s.z * 0.5;
      let along = dot(d, -way);
      let off = length(d + way * along);
      col += vec3f(0.9, 0.96, 1.0) * s.w * exp(-off / (0.0009 + px * 0.5)) * exp(-max(along, 0.0) * 16.0) * step(0.0, along);
    }
  }
  // Mountains of snow, which take the color of the sky.
  if (hill < px) {
    let face = noise(vec2f(p.x * 13.0 / wide + p.y * 9.0, p.y * 26.0)) * 0.6 + 0.4 * noise(vec2f(p.x * 40.0 - p.y * 30.0, p.y * 60.0));
    let rock = smoothstep(0.52, 0.72, face);
    let snow = vec3f(0.036, 0.058, 0.108) + light * (0.13 + 0.1 * face);
    let mount = mix(snow, vec3f(0.012, 0.017, 0.032) + light * 0.02, rock * 0.75);
    let haze = exp(-(p.y - SHORE) * 26.0);
    col = mix(col, mix(mount, vec3f(0.024, 0.045, 0.085) + light * 0.08, haze * 0.8), cover(hill, px));
  }
  let back = pines(p, 46.0, 0.062, 11, px);
  col = mix(col, vec3f(0.008, 0.014, 0.026) + light * (0.016 + 0.05 * back.y), back.x);
  let home = 0.44 * wide;
  let puff = smoke(p, home);
  col = mix(col, vec3f(0.12, 0.15, 0.22) + light * 0.34 + vec3f(0.1, 0.05, 0.02) * exp(-(p.y - SHORE - 0.14) * 24.0), clamp(puff * 0.85, 0.0, 1.0));
  // Taller pines stand round the cabin and on the left.
  let grove = smoothstep(0.1, 0.24, abs(p.x / wide - 0.42)) * smoothstep(0.44, 0.24, abs(p.x / wide - 0.42)) + smoothstep(-0.2, -0.46, p.x / wide);
  let near = pines(p, 21.0, 0.06 + 0.15 * clamp(grove, 0.0, 1.0), 29, px);
  let warm = vec3f(1.0, 0.55, 0.2) * 0.03 * exp(-abs(p.x - home + 0.03) * 13.0);
  col = mix(col, vec3f(0.005, 0.01, 0.017) + light * (0.012 + 0.09 * near.y) + warm, near.x);
  col = cabin(col, p, home, px);
  return mix(col, vec3f(0.006, 0.009, 0.015) + light * 0.02, elk(p, px));
}

// A fox on the near shore, in its winter coat.
fn fox(col: vec3f, p0: vec2f, ground: f32, soft: f32) -> vec3f {
  let it = uniforms.fox;
  if (it.w < 0.01) {
    return col;
  }
  var p = (p0 - vec2f(it.x, ground)) / 0.105;
  p.x *= sign(it.y);
  if (abs(p.x) > 1.75 || p.y > 1.4 || p.y < -0.1) {
    return col;
  }
  let go = clamp(abs(it.y) * 2.0 - 1.0, 0.0, 1.0);
  let f = it.z;
  let t = uniforms.now.x;
  // The back gives with each step, and the chest leads it.
  let bob = 0.028 * sin(f * 2.0) * go;
  let q = p - vec2f(0.0, bob + 0.012 * sin(t * 1.7) * (1.0 - go) * smoothstep(-0.6, 0.4, p.x) + 0.02 * go * sin(f * 2.0 - p.x * 2.6));
  var d = limb(q, vec2f(-0.4, 0.56), vec2f(-0.05, 0.6), 0.17, 0.15);
  d = join(d, limb(q, vec2f(-0.05, 0.6), vec2f(0.34, 0.57), 0.15, 0.2), 0.08);
  // When it stands it looks up to the light.
  let head = mix(vec2f(0.6, 0.98) + 0.012 * vec2f(sin(t * 0.7), cos(t * 0.9)), vec2f(0.78, 0.8), go);
  d = join(d, limb(q, vec2f(0.36, 0.66), head - vec2f(0.04, 0.03), 0.17, 0.12), 0.09);
  let snout = mix(vec2f(0.22, 0.05), vec2f(0.25, -0.08), go);
  d = join(d, limb(q, head, head + snout, 0.125, 0.026), 0.04);
  let e = q - head;
  let flick = 0.03 * pow(max(sin(t * 0.6), 0.0), 30.0);
  d = min(d, limb(q, head + vec2f(-0.07, 0.07), head + vec2f(-0.13 - flick, 0.27), 0.06, 0.008));
  d = min(d, limb(q, head + vec2f(0.0, 0.09), head + vec2f(-0.01, 0.27), 0.052, 0.008));
  for (var k = 0; k < 4; k++) {
    let hind = f32(k / 2);
    let right = f32(k % 2);
    // In a trot the legs go in pairs across.
    let a = f + 3.1416 * abs(hind - right);
    let hip = vec2f(mix(0.34, -0.42, hind) + 0.05 * right, 0.5);
    let foot = vec2f(hip.x + 0.02 + 0.24 * sin(a) * go, 0.03 + 0.13 * max(cos(a), 0.0) * go);
    let bend = mix(-0.045, 0.1, hind) - 0.05 * max(cos(a), 0.0) * go * (1.0 - 2.0 * hind);
    let knee = mix(hip, foot, 0.52) + vec2f(-bend, 0.03 * hind);
    d = join(d, limb(q, hip, knee, mix(0.09, 0.115, hind), 0.045), 0.05);
    d = join(d, min(limb(q, knee, foot, 0.042, 0.03), limb(q, foot, foot + vec2f(0.05, -0.005), 0.03, 0.022)), 0.02);
  }
  // The brush follows in a slow wave.
  let wag = mix(0.09 * sin(t * 0.8), 0.07 * sin(f - 0.8), go);
  let t1 = vec2f(-0.78, mix(0.36, 0.56, go) + wag * 0.5);
  let t2 = vec2f(-1.16, mix(0.2, 0.52, go) + wag * 1.4);
  let t3 = vec2f(-1.42, mix(0.22, 0.44, go) + wag * 2.2);
  let tail = join(join(limb(q, vec2f(-0.5, 0.58), t1, 0.06, 0.12), limb(q, t1, t2, 0.12, 0.15), 0.06), limb(q, t2, t3, 0.15, 0.02), 0.06);
  d = join(d, tail, 0.05) + 0.022 * (noise(q * vec2f(26.0, 40.0)) - 0.5);
  let light = uniforms.sky.y * (uniforms.low.rgb * 0.62 + uniforms.mid.rgb * 0.38);
  let fur = noise(q * vec2f(16.0, 34.0));
  var coat = mix(vec3f(0.3, 0.115, 0.035), vec3f(0.42, 0.2, 0.08), fur) * 0.62;
  coat = mix(coat, vec3f(0.36, 0.37, 0.4) * 0.8, smoothstep(0.5, 0.4, q.y) * smoothstep(-0.2, 0.2, q.x) + smoothstep(0.02, 0.1, q.x - head.x) * smoothstep(0.0, -0.05, e.y) + smoothstep(-1.14, -1.28, q.x));
  coat = mix(coat, vec3f(0.03, 0.025, 0.03), smoothstep(0.3, 0.14, q.y) * step(-0.62, q.x));
  coat *= 0.6 + 0.6 * clamp(q.y, 0.0, 1.0);
  // Light of the sky lies on its back.
  coat += light * (0.06 + 0.32 * exp(-pow(d / 0.05, 2.0)) * smoothstep(0.3, 0.7, q.y));
  coat = mix(coat, vec3f(0.01), cover(length(e - vec2f(0.05, 0.03)) - 0.02, soft / 0.105));
  return mix(col, coat, cover(d, soft / 0.105) * it.w);
}

fn bank(x: f32) -> f32 {
  return -0.425 + 0.035 * sin(x * 2.1 + 1.0) + 0.014 * sin(x * 5.3) + 0.03 * smoothstep(0.2, 0.9, abs(x));
}

fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  let wide = clamp(aspect / 1.6, 0.42, 1.4);
  let spot = floor(uv * nsh.size * nsh.scale);
  let grain = fract(52.9829189 * fract(dot(spot, vec2f(0.06711056, 0.00583715))));
  let light = uniforms.sky.y * (uniforms.low.rgb * 0.62 + uniforms.mid.rgb * 0.38);
  var col: vec3f;
  if (p.y >= SHORE) {
    // Behind the hills nobody needs the light.
    let open = p.y - SHORE - ridge(p.x / wide * 0.9) > -px;
    var glow = vec3f(0.0);
    if (open) {
      glow = aurora(p, grain);
    }
    col = above(p, wide, px, glow, 1.0);
  } else {
    // The ice. It shows what is above, a little drawn out, and near one it gets clearer.
    let deep = SHORE - p.y;
    let near = 1.0 / (0.03 + deep);
    let g = vec2f(p.x * near, near);
    // Ice does not move. It draws all that stands on the shore softly downwards.
    let rough = (noise(g * vec2f(1.6, 0.8)) - 0.5) * 0.012;
    let glow = aurora(vec2f(p.x + rough * 2.0, SHORE + 0.02 + deep * 2.35), grain);
    let far = px * 2.0 + 0.0016 + 0.012 * deep;
    for (var i = 0; i < 3; i++) {
      let y = deep * (1.18 - 0.2 * f32(i)) + rough * deep;
      col += above(vec2f(p.x + rough * deep * 2.0, SHORE + max(y, 0.0005)), wide, far * (1.0 + 0.5 * f32(i)), glow, 0.1) * (0.46 - 0.13 * f32(i));
    }
    // A little dull, and the light of the sky lies on all of it.
    col = col * (0.8 - 0.35 * deep) + glow * 0.2 + vec3f(0.007, 0.016, 0.029) + light * 0.03;
    // Snow that the wind left on it, and cracks deep inside.
    let field = cloud(g * vec2f(0.42, 0.66) + 3.0) + 0.05 * noise(g * 7.0);
    let drift = smoothstep(0.55, 0.63, field) * smoothstep(0.008, 0.05, deep);
    let snow = vec3f(0.05, 0.08, 0.145) + light * 0.34 + glow * 0.1;
    col = mix(col, snow * (0.72 + 0.5 * smoothstep(0.55, 0.75, field)), drift * 0.72);
    let bend = vec2f(noise(g * 0.7), noise(g * 0.7 + 5.0)) * 1.6;
    let c1 = abs(noise(g * 0.36 + bend * 0.3) - 0.5);
    let c2 = abs(noise(g * 0.9 + bend * 0.4 + 9.0) - 0.5);
    let c3 = abs(noise(g * 2.3 + bend + 17.0) - 0.5);
    let crack = exp(-c1 * 95.0) + 0.55 * exp(-c2 * 90.0) + 0.25 * exp(-c3 * 60.0) + 0.16 * exp(-c1 * 14.0);
    col += (vec3f(0.07, 0.115, 0.16) + light * 0.4) * crack * (1.0 - drift) * smoothstep(0.015, 0.09, deep) * (0.6 + 0.6 * uniforms.sound.x);
    // The far edge of the lake, with a breath of mist.
    col += (vec3f(0.03, 0.045, 0.075) + light * 0.1) * exp(-deep * 60.0) * 0.8;
    // Light from the window lies on the ice.
    let home = 0.44 * wide - 0.03;
    col += vec3f(1.0, 0.5, 0.16) * 0.16 * exp(-pow((p.x - home) / (0.018 + deep * 0.24), 2.0)) * exp(-deep * 13.0) * (0.75 + 0.5 * noise(vec2f(p.x * 30.0, p.y * 170.0)));
  }
  col += (vec3f(0.018, 0.028, 0.05) + light * 0.06) * exp(-pow((p.y - SHORE - 0.006) / 0.016, 2.0)) * (0.35 + 0.8 * noise(vec2f(p.x * 5.0 - uniforms.now.x * 0.03, uniforms.now.x * 0.02)));

  // The near shore: deep snow with a few grasses, and one big pine as a frame.
  let ground = bank(p.x);
  if (p.y < ground + px) {
    let lie = (ground - p.y);
    let soft = cloud(vec2f(p.x * 6.0, p.y * 17.0));
    var snow = (vec3f(0.05, 0.08, 0.155) + light * 0.33) * (0.55 + 0.75 * soft) * (1.0 - 1.6 * lie);
    snow += (vec3f(0.12, 0.17, 0.26) + light * 0.6) * exp(-lie * 90.0) * 0.5;
    let c = vec2i(floor(p * 210.0));
    let spark = step(0.985, rand(c.x, c.y)) * pow(0.5 + 0.5 * sin(uniforms.now.x * 1.3 + rand(c.y, c.x) * 60.0), 8.0);
    let at = fract(p * 210.0) - 0.5;
    snow += (vec3f(0.3) + light) * spark * exp(-dot(at, at) * 26.0) * 1.4;
    col = mix(col, snow, cover(p.y - ground, px));
  }
  for (var i = 0; i < 14; i++) {
    let h = rand(i, 5);
    let x = (select(0.24, -0.56, i < 6) + (h - 0.5) * 0.17) * wide;
    let high = 0.045 + 0.05 * rand(i, 8);
    let u = (p.y - bank(x) + 0.006) / high;
    if (u < 0.0 || u > 1.0 || abs(p.x - x) > 0.06) {
      continue;
    }
    let lean = (rand(i, 9) - 0.5) * 0.05 + 0.006 * sin(uniforms.now.x * 0.9 + h * 6.0);
    let d = abs(p.x - x - lean * u * u) - 0.0011 * (1.2 - u);
    col = mix(col, vec3f(0.028, 0.026, 0.03) + light * 0.12 * u, cover(d, px));
  }
  col = fox(col, p, bank(uniforms.fox.x) - 0.022, px);
  let tree = vec2f(p.x + 0.86 * wide, p.y + 0.5);
  let u = tree.y / 0.97;
  if (u < 1.0 && abs(tree.x) < 0.36) {
    let sway = 0.004 * sin(uniforms.now.x * 0.5) * u * u;
    let a = abs(tree.x - sway);
    let ragged = noise(vec2f(tree.x * 60.0, tree.y * 60.0)) * 0.022 + noise(vec2f(tree.x * 160.0, tree.y * 130.0)) * 0.01;
    let layer = u * 10.0 + a * 7.0 + 0.7 * noise(vec2f(select(3.0, 8.0, tree.x > 0.0), u * 7.0));
    let saw = fract(layer);
    let w = 0.3 * pow(1.0 - u, 0.9) * (0.5 + 0.62 * (1.0 - saw)) + ragged - 0.016;
    let hit = cover(a - w, px + 0.001);
    let snow = smoothstep(0.52, 0.94, saw + ragged * 8.0 - 0.1) * smoothstep(0.0, 0.05, w - a + 0.02);
    let dark = vec3f(0.004, 0.009, 0.014) + light * 0.018 * noise(tree * 90.0);
    col = mix(col, mix(dark, vec3f(0.04, 0.06, 0.11) + light * 0.36, snow * 0.8), hit);
  }
  // A few flakes, far apart.
  for (var k = 0; k < 2; k++) {
    let grid = 7.0 + 5.0 * f32(k);
    let t = uniforms.now.x * (0.05 + 0.02 * f32(k));
    let g = (p + vec2f(0.03 * sin(uniforms.now.x * 0.3 + f32(k)) - t * 0.3, t)) * grid;
    let c = vec2i(floor(g));
    let h = rand(c.x, c.y + 40 * k);
    if (h > 0.45) {
      let d = length(g - vec2f(c) - vec2f(0.2) - 0.6 * vec2f(rand(c.y, c.x), h)) / grid;
      let size = 0.0013 + 0.0012 * h;
      col += (vec3f(0.12, 0.15, 0.2) + light * 0.3) * exp(-d * d / (size * size)) * 0.9;
    }
  }
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.6;
  col = 1.0 - exp(-col * 1.75);
  col = max(mix(vec3f(dot(col, vec3f(0.3, 0.59, 0.11))), col, 1.28), vec3f(0.0));
  col += (rand(i32(spot.x), i32(spot.y)) - 0.5) / 200.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
