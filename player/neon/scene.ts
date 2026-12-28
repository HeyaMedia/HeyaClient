/**
 * A wet road through a city at night. One unit is about four meters. Each look
 * goes from near to far through the rows of houses on both sides; a look at the
 * road is mirrored and then sees the same city once more.
 */
export const neonShader = /* wgsl */ `
struct Uniforms {
  road: array<vec4f, 5>,
  bands: array<vec4f, 4>,
  cars: array<vec4f, 5>,
  now: vec4f,
  sound: vec4f,
  zone: vec4f,
  sky: vec4f,
  car: vec4f,
  one: vec4f,
  two: vec4f,
  three: vec4f,
};

const EYE = 0.52;
const HORIZON = 0.03;
const GAP = 5.0;
const ROWS = 14;
const EDGE = 1.12;
const TUBE = 2.05;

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
fn plate(p: vec2f, half: vec2f) -> f32 {
  let d = abs(p) - half;
  return max(d.x, d.y);
}
fn hue(i: i32) -> vec3f {
  let k = ((i % 3) + 3) % 3;
  return select(select(uniforms.three.rgb, uniforms.two.rgb, k == 1), uniforms.one.rgb, k == 0);
}
fn band(i: i32) -> f32 {
  let k = ((i % 16) + 16) % 16;
  return uniforms.bands[k / 4][k % 4];
}
// How far to the side the road is at a distance. It is known each four units.
fn knot(i: i32) -> f32 {
  let k = clamp(i, 0, 19);
  return uniforms.road[k / 4][k % 4];
}
fn bend(z: f32) -> f32 {
  let x = clamp(z / 4.0, 0.0, 18.99);
  let i = i32(floor(x));
  let f = x - f32(i);
  let a = select(knot(i - 1), knot(1), i == 0);
  let b = knot(i);
  let c = knot(i + 1);
  let d = select(knot(i + 2), 2.0 * knot(19) - knot(18), i > 17);
  return 0.5 * (2.0 * b + (c - a) * f + (2.0 * a - 5.0 * b + 4.0 * c - d) * f * f + (3.0 * b - a - 3.0 * c + d) * f * f * f);
}
fn mist() -> vec3f {
  let night = uniforms.sky.x;
  return mix(mix(uniforms.one.rgb, vec3f(1.0, 0.42, 0.32), 0.45) * 0.42, mix(uniforms.two.rgb, vec3f(0.2, 0.25, 0.6), 0.4) * 0.17, night);
}

// The sky with sun or moon, and the city at the end of the road.
fn heaven(p: vec2f, px: f32) -> vec3f {
  let night = uniforms.sky.x;
  let turn = uniforms.sky.z;
  let up = max(p.y, 0.0);
  let high = mix(vec3f(0.045, 0.018, 0.12), vec3f(0.004, 0.006, 0.022), night);
  let mid = mix(mix(uniforms.two.rgb, vec3f(0.5, 0.12, 0.5), 0.5) * 0.3, uniforms.two.rgb * 0.05 + vec3f(0.006, 0.01, 0.035), night);
  var col = mix(mix(mist(), mid, smoothstep(0.0, 0.2, up)), high, smoothstep(0.12, 0.5, up));
  let q = vec2f(p.x + turn, p.y);
  let s = q * 80.0;
  let c = vec2i(floor(s));
  let h = rand(c.x, c.y);
  if (h > 0.88) {
    let d = length(s - vec2f(c) - 0.2 - 0.6 * vec2f(rand(c.y, c.x), fract(h * 91.0))) / 80.0;
    col += vec3f(0.7, 0.8, 1.0) * exp(-d * d / (4e-7 + px * px * 0.3)) * (h - 0.86) * 5.0 * smoothstep(0.08, 0.3, up) * (0.25 + 0.75 * night);
  }
  // The sun goes down behind the city. Later the moon stands higher.
  let sun = q - vec2f(0.0, mix(0.15, -0.3, smoothstep(0.1, 0.62, night)));
  let r = length(sun);
  let size = 0.165;
  let slit = step(0.5 - 0.42 * smoothstep(0.35, -1.0, sun.y / size), fract(sun.y * 34.0 - uniforms.now.x * 0.05)) ;
  let bars = select(1.0, slit, sun.y < size * 0.3);
  let face = mix(vec3f(0.95, 0.1, 0.36), vec3f(1.0, 0.62, 0.16), smoothstep(-size, size, sun.y));
  col += mix(face, uniforms.one.rgb, 0.22) * cover(r - size, px) * bars * (0.74 + 0.1 * uniforms.sound.w);
  col += mix(uniforms.one.rgb, vec3f(1.0, 0.4, 0.3), 0.6) * exp(-max(r - size, 0.0) * 7.0) * 0.26 * (1.0 - night * 0.8);
  let moon = q - vec2f(0.17, mix(-0.25, 0.3, smoothstep(0.5, 0.95, night)));
  let m = length(moon);
  let marks = 0.7 + 0.3 * cloud(moon * 34.0 + 4.0);
  col += vec3f(0.92, 0.94, 1.0) * cover(m - 0.05, px) * marks * 0.95;
  col += mix(vec3f(0.5, 0.6, 1.0), uniforms.two.rgb, 0.5) * (exp(-max(m - 0.05, 0.0) * 13.0) * 0.2 + exp(-m * 4.0) * 0.07) * night;
  // Thin clouds take their light from the city.
  let veil = smoothstep(0.52, 0.8, cloud(vec2f(q.x * 2.4 + uniforms.now.x * 0.004, up * 9.0)));
  col = mix(col, mist() * 0.9 + uniforms.one.rgb * 0.05, veil * 0.38 * smoothstep(0.42, 0.1, up));
  // The skyline: three rows of towers, each with a band of the sound.
  let open = uniforms.zone.w;
  for (var k = 0; k < 3; k++) {
    let wide = 0.026 - 0.005 * f32(k);
    let x = (q.x + f32(k) * 0.37 + 9.0) / wide;
    let i = i32(floor(x));
    let f = fract(x) - 0.5;
    let g = rand(i, 40 + k);
    let own = band(i32(g * 97.0));
    let middle = exp(-pow(q.x * mix(1.9, 1.05, open), 2.0));
    let tall = (0.018 + (0.035 + 0.115 * g * g) * middle * mix(0.6, 1.28, open)) * (0.55 + 0.75 * own * (0.4 + 0.6 * open) + 0.2 * open) * (0.72 + 0.16 * f32(2 - k));
    let half = 0.34 + 0.14 * rand(i, 50 + k);
    // Some have a step or a mast on top.
    let shape = select(half, half * 0.6, up > tall * 0.8 && g > 0.5);
    let body = max(abs(f) - shape, (up - tall) / wide);
    let mast = max(abs(f) - 0.03, (up - tall * 1.22) / wide);
    let hit = cover(min(body, select(1.0, mast, g > 0.7)), px / wide);
    if (hit > 0.0) {
      let w = vec2f(f * 9.0, up / wide * 9.0);
      let lit = step(0.5, rand(i * 31 + i32(floor(w.x)), i32(floor(w.y)) + k * 77)) * step(0.22, fract(w.x)) * step(0.35, fract(w.y));
      let soft = clamp(1.4 - px / wide * 12.0, 0.0, 1.0);
      let glow = mix(0.24, lit, soft) * (0.16 + 0.85 * own * smoothstep(tall, 0.0, up - tall * own * 0.4));
      let dark = mix(mist() * 0.32, vec3f(0.006, 0.006, 0.016), 0.35 + 0.25 * f32(k));
      let edge = smoothstep(2.2 * px, 0.0, abs(up - tall)) * step(0.35, g);
      col = mix(col, dark + mix(hue(i), vec3f(1.0, 0.82, 0.6), 0.45) * glow * (0.5 + 0.4 * open) + hue(i + k) * edge * (0.35 + 0.7 * own), hit);
    }
  }
  col += mist() * exp(-up * 22.0) * 0.75;
  return col;
}

// The front of a house, or its side along the road: windows, a sign, a line of light on top.
fn house(id: i32, at: vec2f, tall: f32, long: f32, level: f32, far: f32, step_: f32) -> vec3f {
  let own = hue(id);
  let kind = rand(id, 7);
  let grid = select(vec2f(2.6, 2.1), vec2f(1.5, 3.2), kind > 0.55);
  let g = at * grid;
  let c = vec2i(floor(g));
  let f = fract(g);
  let gap = select(vec2f(0.17, 0.26), vec2f(0.06, 0.36), kind > 0.55);
  let glass = smoothstep(gap.x - step_ * grid.x, gap.x + step_ * grid.x, 0.5 - abs(f.x - 0.5)) * smoothstep(gap.y - step_ * grid.y, gap.y + step_ * grid.y, 0.5 - abs(f.y - 0.5));
  let someone = rand(c.x + id * 57, c.y);
  let warm = mix(vec3f(1.0, 0.68, 0.36), own, 0.35 + 0.4 * rand(c.y, id));
  // The house is a meter for its band: up to there the windows are full of its color.
  let up = at.y / tall;
  let full = smoothstep(0.06, -0.06, up - level * 0.96);
  var col = vec3f(0.007, 0.007, 0.014) + own * 0.012 + mist() * 0.03;
  let shine = mix(select(0.0, 0.42 * someone, someone > 0.62), 0.16 + 0.95 * someone, full * 0.85);
  let near = clamp(1.6 - step_ * grid.y * 2.4, 0.0, 1.0);
  col += step(0.94, at.y) * mix(warm, own * 1.15, full * 0.75) * mix(0.3 * (0.15 + full), glass * shine, near) * 0.95;
  // A line of light on the roof and at the corners.
  let line = 0.022 + step_;
  let rim = min(abs(at.y - tall + 0.05), min(abs(at.x - 0.03), abs(at.x - long + 0.03)));
  col += hue(id + 1) * exp(-rim / line) * (0.24 + 1.0 * level) * (0.35 + 0.65 * step(0.4, kind));
  // Shops below: panes with goods behind them, a door, and a line of light above.
  if (at.y < 0.8) {
    let shop = id * 13 + i32(floor(at.x / 1.25));
    let in_shop = vec2f(fract(at.x / 1.25) * 1.25, at.y);
    let open = step(0.3, rand(shop, 5));
    let tint = mix(hue(shop), vec3f(1.0, 0.84, 0.62), 0.5 * rand(shop, 6) + 0.2);
    let pane = plate(in_shop - vec2f(0.5, 0.36), vec2f(0.4, 0.22));
    let door = plate(in_shop - vec2f(1.05, 0.3), vec2f(0.1, 0.28));
    let glass_ = cover(min(pane, door), 0.012 + step_);
    let goods = 0.45 + 0.55 * smoothstep(0.12, 0.3, at.y - 0.14 * rand(i32(floor(in_shop.x * 11.0)), shop));
    let lamp_ = 0.75 + 0.45 * exp(-pow((in_shop.x - 0.5) * 3.0, 2.0));
    col = mix(vec3f(0.008, 0.008, 0.013) + own * 0.02, tint * goods * lamp_ * (0.09 + 0.5 * open), glass_);
    let word = abs(at.y - 0.69) - 0.035;
    let letters = step(0.28, fract(in_shop.x * 7.0 + rand(shop, 8))) * step(abs(in_shop.x - 0.5), 0.36);
    col += hue(shop + 1) * cover(word, 0.008 + step_) * letters * open * (0.6 + 0.5 * uniforms.sound.w);
    col += hue(shop + 1) * exp(-abs(at.y - 0.69) * 9.0) * exp(-abs(in_shop.x - 0.5) * 2.0) * 0.16 * open;
  }
  // A tall sign of signs that no one can read.
  let place = 0.6 + (long - 1.4) * rand(id, 9);
  let sign_ = vec2f(at.x - place, at.y - 2.3 - rand(id, 12));
  if (rand(id, 11) > 0.25 && tall > 3.6) {
    let size = vec2f(0.22, 1.15);
    let d = plate(sign_, size);
    let cell = sign_ * vec2f(9.0, 4.4) + 40.0;
    let part = floor(cell * 2.0);
    let mark = step(0.46, rand(i32(part.x) + id, i32(part.y))) * step(0.13, fract(cell.y));
    let flick = 0.8 + 0.2 * step(0.06, noise(vec2f(uniforms.now.x * 5.0, f32(id % 97))));
    let light = hue(id + 2) * (mark * 0.95 + 0.1) * (0.6 + 0.65 * uniforms.sound.w) * flick;
    col = mix(col, light, cover(d, 0.01 + step_));
    col += hue(id + 2) * exp(-abs(d) * 9.0) * 0.28 * flick;
  }
  return mix(col, mist() * 0.7, 1.0 - exp(-far * 0.021));
}

struct Seen { col: vec3f, far: f32 };

// What a look meets. For the mirror in the road the eye is below the ground.
fn city(p: vec2f, eye: f32, from_z: f32, px: f32) -> Seen {
  let base = i32(uniforms.now.z);
  let part = uniforms.now.w * GAP;
  var out: Seen;
  var glow = vec3f(0.0);
  var last = 0.05;
  for (var k = 0; k < ROWS; k++) {
    let id = base + k;
    let z0 = f32(k) * GAP - part;
    let z1 = z0 + GAP;
    if (z1 < from_z || z1 < 0.1) {
      last = max(z1, 0.05);
      continue;
    }
    let n = f32(id);
    let tunnel = n >= uniforms.zone.x && n < uniforms.zone.y;
    let bridge = n >= uniforms.zone.y && n < uniforms.zone.z;
    let near = max(z0, 0.06);
    let c0 = bend(near);
    let m = (bend(z1) - c0) / (z1 - near);
    if (tunnel) {
      // A round tube with rings of light that run ahead.
      if (n == uniforms.zone.x && z0 > 0.1) {
        let a = vec2f(p.x * z0 - c0, p.y * z0 + eye - 0.35);
        let ring = length(a) - TUBE;
        if (ring > 0.0 && a.y < 7.5 + 0.5 * noise(vec2f(a.x * 0.6, n)) && z0 > from_z) {
          var wall = vec3f(0.02, 0.018, 0.028) + mist() * 0.14 * cloud(a * 1.4);
          wall += uniforms.one.rgb * exp(-ring * 7.0) * (0.9 + 0.8 * uniforms.sound.w);
          out.col = mix(wall, mist() * 0.7, 1.0 - exp(-z0 * 0.021)) + glow;
          out.far = z0;
          return out;
        }
      }
      let r0 = length(vec2f(p.x * near - c0, p.y * near + eye - 0.35));
      let r1 = length(vec2f(p.x * z1 - c0 - m * (z1 - near), p.y * z1 + eye - 0.35));
      if (r1 > TUBE) {
        let u = clamp((TUBE - r0) / max(r1 - r0, 1e-4), 0.0, 1.0);
        let z = mix(near, z1, u);
        if (z > from_z) {
          let a = vec2f(p.x * z - c0 - m * (z - near), p.y * z + eye - 0.35);
          let along = n * GAP + z - z0;
          let angle = atan2(a.x, a.y);
          let step_ = px * z;
          let ring = abs(fract(along / 2.5 + 0.5) - 0.5) * 2.5;
          let which = i32(floor(along / 2.5 + 0.5));
          let run = pow(0.5 + 0.5 * cos((f32(which) * 0.16 - uniforms.now.x * 1.6) * 6.2832), 3.0);
          let power = 0.35 + 0.75 * run * (0.4 + uniforms.sound.w) + 1.1 * uniforms.sky.y;
          var wall = vec3f(0.014, 0.013, 0.02) * (0.7 + 0.6 * noise(vec2f(angle * 7.0, along * 1.7)));
          wall += hue(which) * (exp(-ring / (0.035 + step_)) * 1.3 + exp(-ring * 2.4) * 0.2) * power;
          let strip = abs(abs(angle) - 0.62) * TUBE;
          wall += vec3f(1.0, 0.9, 0.8) * exp(-strip / (0.02 + step_)) * step(0.2, fract(along / 1.25)) * 0.5;
          out.col = mix(wall, mist() * 0.9 + uniforms.sky.y * uniforms.one.rgb * 0.5, 1.0 - exp(-z * 0.018)) + glow;
          out.far = z;
          return out;
        }
      }
      continue;
    }
    for (var side = -1.0; side < 1.5; side += 2.0) {
      let key = id * 2 + i32(side);
      if (bridge) {
        // Cables in the plane beside the road, and a gate of light now and then.
        let w = side * (EDGE + 0.34);
        let z = (w + c0 - m * near) / select(p.x - m, 1e-4, abs(p.x - m) < 1e-4);
        if (z > near && z <= z1 && z > from_z) {
          let y = p.y * z + eye;
          let t = fract((n - uniforms.zone.y + (z - z0) / GAP) / 6.0);
          let sag = 0.75 + 7.6 * pow(abs(2.0 * t - 1.0), 2.0);
          let step_ = px * z * 1.2;
          let fade = exp(-z * 0.022);
          glow += uniforms.one.rgb * exp(-abs(y - sag) / (0.028 + step_)) * fade * (0.75 + 0.8 * uniforms.sound.w);
          let rope = abs(fract(t * 42.0) - 0.5) / 42.0 * 6.0 * GAP;
          glow += uniforms.two.rgb * exp(-rope / (0.012 + step_)) * step(0.3, y) * step(y, sag) * 0.2 * fade;
          glow += uniforms.three.rgb * exp(-abs(y - 0.34) / (0.02 + step_)) * 0.55 * fade;
        }
        if ((id - i32(uniforms.zone.y)) % 6 == 0 && z0 > max(from_z, 0.12) && side > 0.0) {
          let a = vec2f(p.x * z0 - c0, p.y * z0 + eye);
          let step_ = px * z0;
          let post = max(abs(abs(a.x) - EDGE - 0.34 + a.y * 0.02) - 0.13, max(a.y - 8.6, -a.y));
          let bar = min(max(abs(a.y - 6.7) - 0.16, abs(a.x) - EDGE - 0.3), max(abs(a.y - 3.6) - 0.13, abs(a.x) - EDGE - 0.34));
          let d = min(post, bar);
          if (d < step_) {
            let edge = exp(-abs(d) / (0.02 + step_));
            out.col = mix(vec3f(0.012, 0.012, 0.022) + uniforms.one.rgb * edge * (0.7 + 0.9 * uniforms.sound.w), mist() * 0.7, 1.0 - exp(-z0 * 0.021)) + glow;
            out.far = z0;
            return out;
          }
          glow += uniforms.one.rgb * exp(-d * 5.0) * 0.16 * exp(-z0 * 0.03);
        }
        continue;
      }
      // A lamp or a palm at the edge of the road.
      let post_z = z0 + 0.4 + 2.5 * step(0.0, side);
      if (post_z > max(from_z, 0.3)) {
        let step_ = px * post_z;
        let a = vec2f((p.x * post_z - bend(post_z)) * side - EDGE - 0.17, p.y * post_z + eye);
        let fade = exp(-post_z * 0.03);
        let palm = noise(vec2f(n * 0.11, 3.0)) > 0.54;
        if (palm) {
          let lean = 0.035 * sin(uniforms.now.x * 0.8 + n) ;
          let stem = max(abs(a.x - 0.05 * a.y * a.y * 0.4 - lean * a.y * 0.4) - 0.035, max(a.y - 2.5, -a.y));
          let q = a - vec2f(0.125 + lean, 2.5);
          var crown = length(q) - 0.06;
          if (length(q) < 1.35) {
            // Leaves hang in a bow and move in the wind, each at its own pace.
            for (var j = 0; j < 8; j++) {
              let w = (f32(j) - 3.5) * 0.5 + 0.12 * sin(n + f32(j) * 2.0) + 0.05 * sin(uniforms.now.x * (1.1 + 0.1 * f32(j)) + n);
              let dir = vec2f(sin(w), cos(w) * 0.75);
              let t = clamp(dot(q, dir) / 0.95, 0.0, 1.0);
              let bow = dir * t * 0.95 - vec2f(0.0, 0.62 * t * t);
              let fringe = 0.55 + 0.45 * abs(fract(t * 11.0) - 0.5) * 2.0;
              let e = q - bow;
              crown = min(crown, length(e * vec2f(1.0, select(1.0, 0.62, e.y < 0.0))) - 0.085 * fringe * (1.0 - t) * smoothstep(0.0, 0.12, t) + 0.05 * step(0.97, t));
            }
          }
          let d = min(stem, crown);
          if (d < step_) {
            let edge = exp(-abs(d) / (0.02 + step_));
            out.col = mix(vec3f(0.006, 0.012, 0.014) + hue(key) * edge * 0.24, mist() * 0.7, 1.0 - exp(-post_z * 0.021)) + glow;
            out.far = post_z;
            return out;
          }
        } else {
          let pole = max(abs(a.x) - 0.018, max(a.y - 2.35, -a.y));
          let arm = max(abs(a.y - 2.35) - 0.014, max(a.x, -a.x - 0.42));
          let head = a - vec2f(-0.44, 2.33);
          let bulb = length(head * vec2f(0.55, 1.6));
          glow += mix(hue(id / 4), vec3f(1.0, 0.8, 0.58), 0.55) * (exp(-bulb * bulb * 260.0) * 2.1 + 0.05 / (bulb + 0.07) * exp(-bulb * 1.6) * 0.6) * fade * (0.75 + 0.3 * uniforms.sound.w);
          if (min(pole, arm) < step_) {
            out.col = mix(vec3f(0.014, 0.014, 0.02), mist() * 0.7, 1.0 - exp(-post_z * 0.021)) + glow;
            out.far = post_z;
            return out;
          }
        }
      }
      // The house of this row. Its height breathes with its band.
      let g = rand(key, 1);
      let area = noise(vec2f(n * 0.045, side + 5.0));
      let level = band(key * 5 + i32(g * 7.0));
      let tall = (1.7 + 11.0 * g * g * smoothstep(0.18, 0.7, area) + 2.4 * g) * (0.72 + 0.5 * level);
      let long = 3.5 + 1.1 * rand(key, 2);
      let back = 0.62 + 0.9 * rand(key, 3) * step(tall, 9.0);
      let w = side * (EDGE + back);
      let h0 = z0 + 0.3;
      let z = (w + c0 - m * near) / select(p.x - m, 1e-4, abs(p.x - m) < 1e-4);
      if (z > max(h0, max(from_z, 0.05)) && z < h0 + long) {
        let y = p.y * z + eye;
        if (y < tall && y > -0.01) {
          let step_ = px * z * (1.0 + 0.4 * abs(1.0 / max(abs(p.x), 0.12)));
          out.col = house(key, vec2f(z - h0, y), tall, long, level, z, step_) * 0.86 + glow;
          out.far = z;
          return out;
        }
      }
      if (h0 > max(from_z, 0.1)) {
        let x = (p.x * h0 - c0 - m * (h0 - near)) * side - EDGE - back;
        let y = p.y * h0 + eye;
        let wide = 3.2 + 2.6 * rand(key, 4);
        if (x > 0.0 && x < wide && y < tall && y > -0.01) {
          out.col = house(key + 1000, vec2f(x, y), tall, wide, level, h0, px * h0) * 1.05 + glow;
          out.far = h0;
          return out;
        }
      }
    }
    last = z1;
  }
  out.col = heaven(p, px) + glow;
  out.far = 90.0;
  return out;
}

fn zone_at(z: f32) -> vec2f {
  let n = uniforms.now.z + uniforms.now.w + z / GAP;
  let in_tube = step(uniforms.zone.x, n) * step(n, uniforms.zone.y);
  let on_bridge = step(uniforms.zone.y, n) * step(n, uniforms.zone.z);
  return vec2f(in_tube, on_bridge);
}

fn ground(p: vec2f, px: f32) -> vec3f {
  let z = EYE / max(-p.y, 0.0015);
  let along = (uniforms.now.z + uniforms.now.w) * GAP + z;
  let x = p.x * z - bend(z);
  let a = abs(x);
  let zone = zone_at(z);
  let step_ = px * z;
  let water = zone.y * smoothstep(EDGE + 0.36 - step_, EDGE + 0.36 + step_, a);
  // Wet asphalt: rough where it is dry, smooth in the puddles.
  let local = fract(along / 640.0) * 640.0;
  let pool = smoothstep(0.42, 0.66, cloud(vec2f(x * 1.3, local * 0.32)));
  let near = clamp(1.3 - z * 0.05, 0.0, 1.0);
  let grit = (noise(vec2f(x * 26.0, local * 15.0)) - 0.5) * near;
  let ripple = (noise(vec2f(x * 1.6, local * 3.2 + uniforms.now.x * 0.7)) - 0.5) * 0.05 + (noise(vec2f(x * 0.5, z * 1.2 - uniforms.now.x * 0.9)) - 0.5) * 0.03;
  let shake = mix(grit * mix(0.055, 0.008, pool), ripple, water);
  let look = vec2f(p.x + shake * 0.5, -p.y * mix(0.97, 0.9, water) + abs(shake) * 0.5 + 0.002);
  let seen = city(look, -EYE, z, px * 2.0 + 0.003 * (1.0 - pool));
  let glance = pow(1.0 - clamp(-p.y * 1.25, 0.0, 0.9), 2.0);
  let shine = mix(mix(0.3, 0.72, pool), 0.75, water) * (0.35 + 0.65 * glance);
  var col = mix(vec3f(0.011, 0.011, 0.017) * (0.8 + 0.5 * grit + 0.5), vec3f(0.003, 0.006, 0.016), water) + mist() * 0.05;
  // Light of the city and of the lamps lies on the road.
  let post = abs(fract(along / GAP - 0.33) - 0.5) * 2.0;
  col += mix(uniforms.one.rgb, vec3f(1.0, 0.75, 0.5), 0.5) * 0.045 * (1.0 - zone.x) * (1.0 - water) * post * post * exp(-a * 0.7);
  // Lines on the road.
  if (water < 0.5) {
    let wear = 0.55 + 0.45 * noise(vec2f(x * 14.0, local * 2.2));
    let mid = cover(abs(x) - 0.026, step_ + 0.004) * step(fract(along / 2.0), 0.5);
    let rim = cover(abs(a - EDGE + 0.09) - 0.022, step_ + 0.004);
    let paint = max(mid, rim) * wear * exp(-z * 0.035) * (1.0 - 0.5 * pool);
    col += mix(vec3f(0.75, 0.75, 0.8), uniforms.two.rgb, 0.4 * rim) * paint * (0.18 + 0.3 * exp(-z * 0.2));
    // The curb glows a little.
    col += uniforms.two.rgb * exp(-abs(a - EDGE) / (0.02 + step_)) * 0.3 * (0.5 + uniforms.sound.w) * exp(-z * 0.03);
    // Light of the own car.
    col += vec3f(1.0, 0.93, 0.82) * exp(-pow((x - uniforms.car.x) / (0.24 + 0.085 * z), 2.0)) * smoothstep(2.2, 3.6, z) * exp(-(z - 2.0) * 0.17) * 0.13 * (0.6 + 0.8 * grit + 0.4);
  }
  col += seen.col * shine;
  return mix(col, mist() * 0.75, (1.0 - exp(-z * 0.014)) * 0.75);
}

fn traffic(before: vec3f, p: vec2f, px: f32) -> vec3f {
  var col = before;
  for (var i = 0; i < 5; i++) {
    let c = uniforms.cars[i];
    let z = c.x;
    if (z < 0.6 || z > 68.0) {
      continue;
    }
    let mid = bend(z) + c.y;
    // A dark body between the lamps, with a line of the sky on its roof.
    let b = (p * z - vec2f(mid, 0.2 - EYE));
    let step_ = px * z;
    let seen_ = c.w * exp(-z * 0.03);
    let ab = abs(b.x);
    let hull = length(max(vec2f(ab, abs(b.y + 0.025)) - vec2f(0.2, 0.028), vec2f(0.0))) - 0.045;
    let glass = max(ab - 0.19 + 0.75 * max(b.y - 0.045, 0.0), max(b.y - 0.135 + 0.6 * b.x * b.x, 0.03 - b.y));
    let tires = plate(vec2f(ab - 0.19, b.y + 0.12), vec2f(0.036, 0.06));
    col = mix(col, vec3f(0.003), cover(tires, step_ + 0.003) * seen_);
    col = mix(col, vec3f(0.007, 0.007, 0.013) + mist() * 0.2 * smoothstep(0.03, 0.13, b.y), cover(glass, step_ + 0.003) * seen_);
    col = mix(col, vec3f(0.009, 0.008, 0.014) + mix(mist(), uniforms.two.rgb, 0.4) * 0.3 * smoothstep(-0.03, 0.05, b.y), cover(hull, step_ + 0.003) * seen_);
    let edge = max(exp(-abs(glass) / (0.006 + step_)) * step(0.045, b.y), exp(-abs(hull) / (0.006 + step_)) * step(0.0, b.y) * step(0.0, glass));
    col += mix(uniforms.two.rgb, mist(), 0.4) * edge * 0.3 * seen_;
    let own = select(vec3f(1.0, 0.07, 0.09), vec3f(1.0, 0.92, 0.78), c.z < 0.0);
    for (var side = -1.0; side < 1.5; side += 2.0) {
      let at = vec2f(mid + side * 0.17, 0.175 - EYE) / z;
      let d = p - at;
      let size = 0.03 / z + 0.0006;
      let r = length(d);
      let far = exp(-z * 0.028) * c.w;
      col += own * (exp(-r * r / (size * size)) * 1.6 + size * 0.55 / (r + size) * exp(-r * 9.0) * 0.8) * far;
      // It is mirrored far down the road.
      let low = vec2f(at.x, (-0.17 - EYE) / z);
      let e = p - low;
      let long = exp(-abs(e.x) / (size * 1.7)) * exp(-abs(e.y) / (0.02 + 0.3 / z)) * smoothstep(-0.36 / z - 0.02, -0.7 / z - 0.02, p.y);
      col += own * long * 0.42 * far;
    }
  }
  return col;
}

// The own car from behind: low, wide and dark, with one line of light.
fn wheels(col0: vec3f, p: vec2f, px: f32) -> vec3f {
  let z = 2.35;
  let tilt = uniforms.car.y;
  let at = vec2f(uniforms.car.x + bend(z), -EYE + uniforms.car.z) / z;
  var q = (p - at) * z / 0.27;
  q = vec2f(q.x + q.y * tilt * 0.35, q.y - q.x * tilt);
  let soft = px * z / 0.27;
  var col = col0;
  let a = abs(q.x);
  let glow = uniforms.sound.w;
  let red = mix(vec3f(1.0, 0.05, 0.1), uniforms.one.rgb, 0.25);
  // Its shadow, and the lights in the wet road.
  col *= 1.0 - 0.85 * exp(-pow(max(a - 0.85, 0.0) * 5.0, 2.0)) * exp(-abs(q.y + 0.03) * 9.0);
  let wet = exp(-pow(max(a - 0.8, 0.0) * 4.0, 2.0)) * exp(-abs(q.y + 0.42) * 2.6) * step(q.y, 0.0);
  col += red * wet * (0.16 + 0.34 * glow) * (0.6 + 0.6 * noise(vec2f(q.x * 11.0, q.y * 3.0 + uniforms.now.x * 9.0)));
  if (a > 1.35 || q.y > 1.1 || q.y < -0.12) {
    return col + red * 0.05 * exp(-length(q - vec2f(0.0, 0.45)) * 1.4) * (0.5 + glow);
  }
  let tire = plate(vec2f(a - 0.79, q.y - 0.13), vec2f(0.145, 0.15)) - 0.02;
  col = mix(col, vec3f(0.004), cover(tire, soft));
  // Glass and roof are narrower toward the top.
  let slope = a - (0.8 - 0.62 * pow(clamp((q.y - 0.5) / 0.44, 0.0, 1.0), 1.5) * 0.7);
  let cabin = max(slope, max(q.y - 0.93 + 0.1 * a * a, 0.45 - q.y));
  let sky_ = mist() * 0.5 + hue(i32(floor(q.x * 2.0 + uniforms.now.x * 1.3))) * 0.1;
  col = mix(col, vec3f(0.008, 0.008, 0.014) + sky_ * 0.35 * smoothstep(0.5, 0.95, q.y), cover(cabin, soft));
  col += uniforms.two.rgb * exp(-abs(cabin) / (0.012 + soft)) * 0.28 * step(0.6, q.y);
  let flank = a - (1.0 - 0.1 * pow(abs(q.y - 0.36) * 3.6, 2.0));
  let hull = max(flank, max(q.y - 0.6 + 0.05 * a * a, 0.13 - q.y + 0.05 * step(0.62, a)));
  let paint = vec3f(0.012, 0.011, 0.018) + mix(uniforms.two.rgb, uniforms.one.rgb, 0.5 + 0.5 * q.x) * (0.17 * smoothstep(0.46, 0.6, q.y) + 0.035);
  col = mix(col, paint, cover(hull, soft));
  col += mix(mist(), uniforms.two.rgb, 0.4) * exp(-abs(q.y - 0.585 + 0.05 * a * a) / (0.011 + soft)) * step(a, 0.96) * 0.8;
  // The wing.
  let wing = min(plate(vec2f(q.x, q.y - 0.73 + 0.025 * a * a), vec2f(0.93, 0.02)), plate(vec2f(a - 0.6, q.y - 0.66), vec2f(0.022, 0.07)));
  col = mix(col, vec3f(0.01, 0.01, 0.015) + uniforms.two.rgb * 0.13 * smoothstep(0.71, 0.76, q.y), cover(wing, soft));
  // The panel with the band of light.
  let panel = plate(vec2f(q.x, q.y - 0.415), vec2f(0.87, 0.075)) - 0.012;
  col = mix(col, vec3f(0.004, 0.003, 0.006), cover(panel, soft));
  let lamp = plate(vec2f(q.x, q.y - 0.42), vec2f(0.85, 0.021 + 0.022 * smoothstep(0.42, 0.62, a)));
  let cells = 0.72 + 0.28 * step(0.16, fract(a * 13.0));
  col = mix(col, red * (0.9 + 0.8 * glow) * cells + vec3f(0.3, 0.12, 0.1) * glow, cover(lamp, soft));
  col += red * exp(-max(lamp, 0.0) * 7.0) * (0.12 + 0.3 * glow);
  let plate_ = plate(vec2f(q.x, q.y - 0.255), vec2f(0.15, 0.042));
  col = mix(col, vec3f(0.3, 0.29, 0.26) * (0.6 + 0.4 * step(0.3, fract(q.x * 21.0)) * step(abs(q.y - 0.255), 0.022)), cover(plate_, soft));
  for (var s = -1.0; s < 1.5; s += 2.0) {
    let pipe = length(vec2f(q.x - s * 0.42, q.y - 0.185)) - 0.036;
    col = mix(col, vec3f(0.05) + uniforms.three.rgb * 0.22 * step(-0.012, pipe), cover(pipe, soft));
  }
  return col;
}

fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let zoom = clamp(aspect / 1.6, 0.6, 1.1);
  let px = clamp(fwidth(uv.y), 0.0002, 0.01) / zoom;
  var p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y) / zoom;
  p.y -= HORIZON + 0.02 * (1.0 / zoom - 1.0);
  // The camera leans a little into the bends.
  let lean = uniforms.car.w;
  p = vec2f(p.x + p.y * lean, p.y - p.x * lean);
  var col: vec3f;
  if (p.y > 0.0) {
    col = city(p, EYE, 0.0, px).col;
  } else {
    // Low things as shops and rails stand before the road, so it is asked first what stands there.
    let z = EYE / max(-p.y, 0.0015);
    let front = city(p, EYE, 0.0, px);
    if (front.far < z) {
      col = front.col;
    } else {
      col = ground(p, px);
    }
  }
  col = traffic(col, p, px);
  col = wheels(col, p, px);
  // The light at the end of the tunnel, and a wave of it at the drop.
  col += mix(uniforms.one.rgb, vec3f(1.0, 0.9, 0.8), 0.4) * uniforms.sky.w * (0.35 + exp(-length(p) * 3.0));
  // Fine rain, seen only where there is light.
  for (var k = 0; k < 2; k++) {
    let near = 1.0 + 0.8 * f32(k);
    let slant = p.x * 0.16 + 0.03;
    let fall = vec2f((p.x - p.y * slant) * 95.0 / near, p.y * 3.4 / near + uniforms.now.x * (3.1 + 0.5 * f32(k)));
    let i = i32(floor(fall.x));
    let y = fall.y + rand(i, 3 + k) * 9.0;
    let one_ = step(0.9, rand(i, i32(floor(y)) + 31 * k));
    let long = smoothstep(0.0, 0.05, fract(y)) * smoothstep(0.22, 0.08, fract(y));
    let thin = exp(-pow((fract(fall.x) - 0.5) * 9.0, 2.0));
    col += (col * 1.6 + mist() * 0.12) * one_ * long * thin * (1.0 - uniforms.zone.w * 0.3);
  }
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.75;
  col = 1.0 - exp(-col * 1.9);
  col = max(mix(vec3f(dot(col, vec3f(0.3, 0.59, 0.11))), col, 1.22), vec3f(0.0));
  col += (rand(i32(uv.x * 2048.0), i32(uv.y * 2048.0)) - 0.5) / 210.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
