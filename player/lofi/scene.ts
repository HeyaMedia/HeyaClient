/**
 * A desk by the window on a rainy evening. The cat is drawn over it as a layer
 * of its own. The label of the record and the sleeve show the cover, so those
 * parts are drawn once more around the picture of it.
 */
const picture = /* wgsl */ `
struct Uniforms {
  box: vec4f,
  view: vec4f,
  now: vec4f,
  sound: vec4f,
  weather: vec4f,
  bulbs: array<vec4f, 4>,
  one: vec4f,
  two: vec4f,
  three: vec4f,
};

const LEFT = -0.5;
const RIGHT = 0.3;
const SILL = -0.115;
const TOP = 0.455;
const DESK = -0.205;
const LAMP = vec2f(-0.655, 0.075);
const DISC = vec2f(0.55, -0.325);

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
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}
fn limb(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let d = b - a;
  let u = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0.0, 1.0);
  return length(p - a - d * u) - mix(ra, rb, u);
}
fn hue(i: i32) -> vec3f {
  let k = ((i % 3) + 3) % 3;
  return select(select(uniforms.three.rgb, uniforms.two.rgb, k == 1), uniforms.one.rgb, k == 0);
}
fn shape() -> f32 {
  return select(nsh.size.x / max(nsh.size.y, 1.0), uniforms.view.x, uniforms.view.x > 0.0);
}
const WARM = vec3f(1.0, 0.7, 0.42);
fn warmth() -> f32 {
  return 1.0 + 0.05 * uniforms.sound.x + 0.012 * sin(uniforms.now.x * 7.0);
}
// The light of the lamp and of the window on something in the room.
fn light(p: vec2f) -> vec3f {
  let d = p - LAMP + vec2f(0.0, 0.05);
  let lamp = WARM * (0.16 + 1.5 * exp(-length(d * vec2f(0.82, 1.0)) * 2.7)) * warmth();
  let right = vec3f(1.0, 0.7, 0.42) * 0.34 * exp(-length(p - vec2f(0.62, 0.1)) * 2.6);
  let outside = mix(vec3f(0.3, 0.36, 0.62), vec3f(0.12, 0.15, 0.32), uniforms.weather.y) * 0.32 * exp(-length((p - vec2f(-0.1, 0.0)) * vec2f(0.8, 1.2)) * 1.8);
  return lamp + right + outside;
}

// The town on the hills beyond the glass. haze blurs it, as behind drops.
fn town(q: vec2f, haze: f32) -> vec3f {
  let t = uniforms.now.x;
  let night = uniforms.weather.y;
  let rain = uniforms.weather.x;
  let e = clamp((q.y - 0.02) / 0.45, 0.0, 1.0);
  let low = mix(vec3f(0.62, 0.38, 0.46), vec3f(0.13, 0.12, 0.25), night);
  let high = mix(vec3f(0.2, 0.22, 0.44), vec3f(0.022, 0.03, 0.09), night);
  var col = mix(low, high, pow(e, 0.7));
  let veil = cloud(vec2f(q.x * 3.0 + t * 0.012, q.y * 7.0));
  col = mix(col, mix(vec3f(0.36, 0.3, 0.44), vec3f(0.075, 0.075, 0.15), night), smoothstep(0.35, 0.75, veil) * (0.35 + 0.5 * rain));
  // When the rain stops for a while, the moon and some stars come out.
  let clear = 1.0 - smoothstep(0.1, 0.45, rain);
  let moon = length(q - vec2f(0.13, 0.36));
  col += vec3f(1.0, 0.95, 0.82) * (cover(moon - 0.03, 0.004) * 0.9 + 0.2 * exp(-moon * 13.0)) * clear * (0.3 + 0.7 * night);
  let s = q * 60.0;
  let sc = vec2i(floor(s));
  let sh = rand(sc.x, sc.y);
  if (sh > 0.9) {
    let d = length(s - vec2f(sc) - 0.5);
    col += vec3f(0.9, 0.92, 1.0) * exp(-d * d * 40.0) * (sh - 0.88) * 6.0 * clear * night * (0.6 + 0.4 * sin(t * 2.0 + sh * 90.0));
  }
  let soft = 0.0016 + haze;
  for (var k = 0; k < 4; k++) {
    let n = f32(k);
    let wide = 0.062 + 0.031 * n;
    let x = (q.x + n * 0.213) / wide;
    let i = i32(floor(x));
    let f = fract(x) - 0.5;
    let g = rand(i, 60 + k);
    let hill = 0.155 - 0.062 * n + 0.035 * sin(q.x * (4.2 + n) + n * 2.0 + 0.6);
    let base = 0.155 - 0.062 * n + 0.035 * sin(((f32(i) + 0.5) * wide - n * 0.213) * (4.2 + n) + n * 2.0 + 0.6);
    let tall = wide * (0.55 + 0.75 * g);
    let half = wide * (0.33 + 0.14 * rand(i, 70 + k));
    let gx = abs(f * wide);
    // Some roofs are steep, some flat.
    let steep = 0.75 * step(0.32, g);
    let roof = q.y - base - tall - max(half - gx, 0.0) * steep;
    let wall = max(gx - half * select(1.12, 1.0, q.y < base + tall), roof);
    let tree = q.y - hill - 0.02 * noise(vec2f(q.x * 90.0, n)) - 0.012;
    let far = 1.0 - n / 4.0;
    let air = mix(vec3f(0.34, 0.27, 0.4), vec3f(0.065, 0.07, 0.15), night);
    let body = mix(mix(vec3f(0.12, 0.09, 0.15), vec3f(0.022, 0.024, 0.052), night), air, 0.2 + 0.62 * far * (0.6 + 0.4 * rain));
    col = mix(col, body * 0.82, cover(tree, soft));
    let hit = cover(wall, soft);
    var face = body * (0.95 + 0.35 * g);
    face = mix(face, body * 0.7, step(base + tall, q.y));
    let w = vec2f((f * wide + half) / (0.0125 + 0.0035 * n), (q.y - base) / (0.0155 + 0.0035 * n));
    let c = vec2i(floor(w));
    let part = fract(w) - 0.5;
    let seen = select(0.0, 1.0, q.y < base + tall - 0.004 && gx < half - 0.003 && q.y > base - 0.03);
    let home = rand(c.x + i * 17, c.y + k * 50);
    // Somebody comes home, somebody goes to bed.
    let awake = step(0.66, fract(home * 13.0 + t * 0.0021 * (0.5 + home)));
    let pane = cover(max(abs(part.x) - 0.27, abs(part.y) - 0.3), 0.12 + haze * 40.0);
    let shine = mix(vec3f(1.0, 0.7, 0.34), mix(vec3f(1.0, 0.86, 0.6), hue(i + c.y), 0.35), home) * (0.75 + 0.35 * uniforms.bulbs[(c.x & 3)][c.y & 3]);
    face = mix(face, shine, pane * seen * awake * (0.45 + 0.4 * night) * (0.55 + 0.45 * (1.0 - far * 0.5)));
    col = mix(col, face, hit);
    col += shine * hit * seen * awake * 0.05;
    // Between the second and the third row a small train goes by.
    if (k == 1) {
      let track = q.y - 0.071;
      let bridge = max(abs(track + 0.0035) - 0.0025, 0.0);
      col = mix(col, body * 0.55, cover(bridge, soft));
      let tx = q.x - uniforms.weather.z;
      let car = fract(tx / 0.074);
      let on = step(0.0, tx) * step(tx, 0.37);
      let hull = max(abs(track - 0.0085) - 0.0085, abs(car - 0.5) * 0.074 - 0.0345);
      let win = cover(max(abs(track - 0.0105) - 0.0032, abs(fract(car * 7.0) - 0.5) - 0.33), 0.003) * step(0.06, car) * step(car, 0.94);
      col = mix(col, mix(body * 1.25 + vec3f(0.03, 0.0, 0.01), vec3f(1.0, 0.84, 0.54), win), cover(hull, soft) * on);
      col += vec3f(1.0, 0.75, 0.4) * exp(-abs(track - 0.0) * 60.0) * on * 0.1;
    }
  }
  // Lamps in the street below.
  for (var i = 0; i < 6; i++) {
    let at = vec2f(-0.47 + 0.155 * f32(i) + 0.02 * rand(i, 5), -0.055 + 0.022 * rand(i, 6));
    let d = length(q - at);
    col += vec3f(1.0, 0.66, 0.32) * (exp(-d * d / (0.00004 + haze * 0.004)) * 0.9 + 0.17 * exp(-d * 24.0)) * (0.4 + 0.6 * night);
  }
  // Rain in the air.
  let r = vec2f((q.x + q.y * 0.07) * 120.0, q.y * 5.5 + t * 4.2);
  let ri = i32(floor(r.x));
  let drop_ = step(0.86, rand(ri, i32(floor(r.y + rand(ri, 3) * 7.0))));
  col += vec3f(0.6, 0.65, 0.85) * drop_ * exp(-pow((fract(r.x) - 0.5) * 6.0, 2.0)) * 0.075 * rain;
  return col;
}

struct Wet { bend: vec2f, much: f32 };
// Drops on the glass: small ones that stay, and larger ones that run down.
fn wet(q: vec2f) -> Wet {
  var out: Wet;
  out.bend = vec2f(0.0);
  out.much = 0.0;
  let t = uniforms.now.x;
  let rain = uniforms.weather.x;
  for (var k = 0; k < 2; k++) {
    let grid = 27.0 + 17.0 * f32(k);
    let g = q * grid + f32(k) * 9.0;
    let c = vec2i(floor(g));
    let h = rand(c.x, c.y + 90 * k);
    let life = fract(t * 0.021 + h * 7.0);
    let size = 0.34 * smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.7, life) * (0.4 + 0.6 * rand(c.y, c.x)) * step(1.0 - 0.42 * rain, h + 0.1);
    let d = fract(g) - 0.5 - 0.22 * vec2f(rand(c.x, c.y + 7) - 0.5, rand(c.x + 7, c.y) - 0.5);
    let r = length(d * vec2f(1.0, 0.86));
    if (size > 0.03 && r < size) {
      out.bend = d / size / grid * 0.9;
      out.much = smoothstep(size, size * 0.6, r);
    }
  }
  let column = q.x * 19.0;
  let i = i32(floor(column));
  let h = rand(i, 200);
  let pace = 0.045 + 0.05 * h;
  let run = t * pace + h * 5.0;
  let turn = i32(floor(run));
  let y = 0.52 - fract(run) * 0.75;
  // It stops and slides, as drops do.
  let stick = 0.022 * sin(fract(run) * 34.0 + h * 9.0);
  let x = (f32(i) + 0.5 + 0.28 * (rand(i, turn) - 0.5) + 0.12 * sin(q.y * 38.0 + h * 20.0)) / 19.0;
  let d = q - vec2f(x, y + stick);
  let on = step(rand(i + 5, turn), rain * 0.85);
  let r = length(d * vec2f(1.0, 0.72));
  if (on > 0.5) {
    if (r < 0.0085) {
      out.bend = d * 2.6;
      out.much = smoothstep(0.0085, 0.0055, r);
    } else if (d.y > 0.0 && abs(d.x) < 0.0042) {
      let fade = exp(-d.y * 9.0);
      out.bend = vec2f(d.x * 2.0, 0.0) * fade;
      out.much = max(out.much, 0.4 * fade * smoothstep(0.0042, 0.002, abs(d.x)));
    }
  }
  return out;
}

fn wood(q: vec2f, dark: vec3f, bright: vec3f) -> vec3f {
  let ring = noise(vec2f(q.x * 2.2 + 3.0, q.y * 34.0 + 1.2 * noise(q * vec2f(2.0, 6.0))));
  let fine = noise(vec2f(q.x * 11.0, q.y * 210.0));
  return mix(dark, bright, ring * 0.65 + fine * 0.35);
}

// A leaf from its stem to its tip, with a rib.
fn leaf(p: vec2f, a: vec2f, b: vec2f, wide: f32) -> vec2f {
  let d = b - a;
  let l = length(d);
  let w = d / l;
  let u = dot(p - a, w) / l;
  let v = dot(p - a, vec2f(-w.y, w.x));
  let edge = wide * pow(max(sin(clamp(u, 0.0, 1.0) * 3.1416), 0.0), 0.75) * (1.15 - 0.45 * u);
  return vec2f(max(abs(v) - edge, max(-u, u - 1.0) * l), v / max(edge, 0.001));
}

fn books(col0: vec3f, p: vec2f, from_x: f32, to_x: f32, floor_: f32, key: i32, px: f32) -> vec3f {
  var col = col0;
  if (p.x < from_x || p.x > to_x || p.y < floor_ || p.y > floor_ + 0.125) {
    return col;
  }
  var x = from_x + 0.006;
  for (var i = 0; i < 22; i++) {
    let g = rand(i, key);
    let wide = 0.0125 + 0.0145 * g;
    let tall = 0.078 + 0.036 * rand(i, key + 1);
    if (rand(i, key + 2) > 0.9) {
      x += 0.03;
    }
    if (x + wide > to_x - 0.005) {
      break;
    }
    let lean = select(0.0, 0.16, rand(i, key + 3) > 0.88);
    let q = vec2f(p.x - x - wide * 0.5 - (p.y - floor_) * lean, p.y - floor_ - tall * 0.5);
    let d = plate(q, vec2f(wide * 0.5 - 0.0008, tall * 0.5 - 0.001)) - 0.001;
    if (d < px) {
      let k = i32(floor(rand(i, key + 4) * 6.0));
      var paint = vec3f(0.55, 0.24, 0.2);
      if (k == 1) { paint = vec3f(0.22, 0.34, 0.38); }
      if (k == 2) { paint = vec3f(0.72, 0.52, 0.3); }
      if (k == 3) { paint = vec3f(0.3, 0.36, 0.25); }
      if (k == 4) { paint = vec3f(0.76, 0.68, 0.56); }
      if (k == 5) { paint = vec3f(0.36, 0.24, 0.38); }
      paint = mix(paint, hue(i), 0.16);
      let round = 0.55 + 0.6 * (1.0 - pow(abs(q.x / wide * 2.0 + 0.35), 2.0));
      let band_ = step(abs(abs(q.y) - tall * 0.33), 0.0016) + step(abs(q.y - tall * 0.1), 0.011) * step(abs(q.x), wide * 0.2) * step(0.4, g);
      let c = mix(paint * round, vec3f(0.85, 0.7, 0.45), clamp(band_, 0.0, 1.0) * 0.5);
      col = mix(col, c * light(p) * 1.35 * smoothstep(-0.006, 0.02, p.y - floor_), cover(d, px));
    }
    x += wide;
  }
  return col;
}

fn whole(p0: vec2f, uv: vec2f, px0: f32) -> vec4f {
  let zoom = clamp(shape() / 1.6, 0.62, 1.16);
  let aside = 0.2 * clamp((1.4 - shape()) / 0.8, 0.0, 1.0);
  let p = vec2f(p0.x / zoom + aside, p0.y / zoom - 0.03 * (1.0 / zoom - 1.0));
  let px = px0 / zoom;
  let t = uniforms.now.x;
  let glow = light(p);
  // The wall.
  var col = vec3f(0.26, 0.185, 0.175) * glow * (0.9 + 0.16 * cloud(p * vec2f(9.0, 7.0)));
  let boards = smoothstep(0.003, 0.0, abs(fract(p.x * 9.0) - 0.5) / 9.0 - 0.0008);
  col *= 1.0 - 0.35 * boards * step(p.y, SILL - 0.03);

  // The window.
  let frame = plate(p - vec2f((LEFT + RIGHT) * 0.5, (SILL + TOP) * 0.5), vec2f((RIGHT - LEFT) * 0.5, (TOP - SILL) * 0.5));
  if (frame < 0.05) {
    let q = p;
    let w = wet(q);
    var view = town(q - w.bend * 3.4, 0.0009 * uniforms.weather.x + w.much * 0.011);
    view += vec3f(0.5, 0.55, 0.7) * w.much * smoothstep(0.2, 1.0, w.bend.y * 60.0) * 0.16;
    // Breath of the room at the lower edge, and the lamp seen in the glass.
    let fog = smoothstep(0.06, 0.0, p.y - SILL) * 0.3 + 0.1 * smoothstep(0.03, 0.0, abs(frame));
    view = mix(view, vec3f(0.35, 0.3, 0.38) * (0.8 - 0.45 * uniforms.weather.y), fog * 0.5);
    view += WARM * 0.13 * exp(-length((p - vec2f(-0.34, 0.2)) * vec2f(1.0, 1.1)) * 9.0);
    col = mix(col, view, cover(frame, px));
    let bars = min(abs(p.x + 0.1) - 0.0085, abs(p.y - 0.235) - 0.0075);
    let rim = min(abs(frame) - 0.013, select(1.0, bars, frame < 0.0));
    let paint = vec3f(0.68, 0.55, 0.46) * glow * (0.62 + 0.3 * step(0.0, frame)) + vec3f(0.02, 0.022, 0.04);
    let shade_ = 0.72 + 0.4 * smoothstep(-0.008, 0.008, select(p.y - 0.235, p.x + 0.1, abs(p.x + 0.1) < 0.0085));
    col = mix(col, paint * shade_, cover(rim, px));
    col *= 1.0 - 0.35 * exp(-max(rim, 0.0) * 160.0) * step(0.0, rim);
  }
  // Curtains hang on both sides.
  for (var side = -1.0; side < 1.5; side += 2.0) {
    let edge = select(RIGHT + 0.018, LEFT - 0.018, side < 0.0);
    let gather = 0.055 + 0.03 * smoothstep(0.1, 0.5, p.y) + 0.018 * smoothstep(0.0, -0.17, p.y);
    let sway = 0.0025 * sin(t * 0.5 + p.y * 9.0 + side);
    let x = (p.x - edge) * side - 0.018 + sway;
    let d = max(abs(x) - gather, max(p.y - 0.5, -p.y - 0.178));
    if (d < px) {
      let fold = sin((x / gather) * 9.5 + 1.2 * sin(p.y * 5.0 + side) );
      let cloth = mix(vec3f(0.44, 0.2, 0.2), hue(1) * 0.42, 0.3);
      let through = vec3f(0.12, 0.12, 0.2) * smoothstep(gather, -gather, x) * (1.0 - 0.6 * uniforms.weather.y);
      col = mix(col, cloth * glow * (0.72 + 0.4 * fold) + through * 0.45, cover(d, px));
    }
  }
  let rod = plate(p - vec2f(-0.1, 0.487), vec2f(0.52, 0.0045)) - 0.002;
  col = mix(col, vec3f(0.4, 0.25, 0.15) * glow, cover(rod, px));

  // A string of small lamps over the window and to the shelf. Each hears a part of the sound.
  for (var i = 0; i < 15; i++) {
    let u = f32(i) / 14.0;
    let x = mix(-0.6, 0.86, u);
    let part = fract(u * 2.0 + 0.0001);
    let y = 0.452 - 0.055 * (1.0 - pow(2.0 * part - 1.0, 2.0)) + 0.002 * sin(t * 0.7 + f32(i));
    let d = length((p - vec2f(x, y)) * vec2f(1.0, 0.86));
    let level = uniforms.bulbs[i / 4][i % 4];
    let own = mix(hue(i), vec3f(1.0, 0.72, 0.38), 0.45);
    col += own * (cover(d - 0.0062, 0.002 + px) * (0.7 + 0.8 * level) + (0.0011 / (d + 0.012)) * exp(-d * 13.0) * (0.7 + 2.0 * level));
  }
  {
    let u = clamp((p.x + 0.6) / 1.46, 0.0, 1.0);
    let part = fract(u * 2.0);
    let y = 0.459 - 0.055 * (1.0 - pow(2.0 * part - 1.0, 2.0));
    col = mix(col, vec3f(0.03, 0.022, 0.02), cover(abs(p.y - y) - 0.0011, px) * step(-0.6, p.x) * step(p.x, 0.86));
  }

  // Shelves with books at the right.
  for (var k = 0; k < 2; k++) {
    let y = 0.247 - 0.178 * f32(k);
    let from_x = 0.432 + 0.03 * f32(k);
    col *= 1.0 - 0.42 * smoothstep(0.045, 0.0, y - 0.012 - p.y) * step(p.y, y - 0.012) * step(from_x - 0.01, p.x);
    col = books(col, p, from_x + select(0.0, 0.1, k == 1), select(0.72, 1.3, k == 1), y, 300 + 40 * k, px);
    let board = plate(p - vec2f(from_x + 0.5, y - 0.006), vec2f(0.51, 0.006));
    col = mix(col, wood(p, vec3f(0.24, 0.12, 0.07), vec3f(0.44, 0.25, 0.14)) * glow * (0.9 + 0.9 * step(y - 0.003, p.y)), cover(board, px));
  }

  // Plants: one on the shelf that hangs down, one on the sill.
  for (var i = 0; i < 26; i++) {
    let vine = i % 3;
    let n = f32(i / 3);
    let swing = 0.004 * sin(t * 0.55 + n * 0.5 + f32(vine) * 2.0);
    let root = vec2f(0.785 + 0.028 * f32(vine), 0.272);
    let drop_ = 0.036 * n;
    let long = 0.33 - 0.07 * f32(vine);
    if (drop_ > long) {
      continue;
    }
    let at = root + vec2f(0.02 * sin(n * 0.9 + f32(vine) * 2.0) + swing * n - 0.022 * (1.0 - exp(-n)) * (1.0 - f32(vine)), 0.012 - drop_);
    let to = at + vec2f(select(-0.03, 0.03, (i / 3) % 2 == 0), -0.021 + swing);
    let l = leaf(p, at, to, 0.0115);
    let tone = mix(vec3f(0.19, 0.36, 0.2), vec3f(0.36, 0.5, 0.24), rand(i, 81));
    col = mix(col, tone * glow * (0.85 + 0.35 * step(0.0, l.y) - 0.3 * exp(-abs(l.y) * 16.0)) * 1.25, cover(l.x, px));
  }
  let pot2 = max(abs(p.x - 0.815) - 0.036 + (0.29 - p.y) * 0.22, max(p.y - 0.302, 0.249 - p.y));
  col = mix(col, vec3f(0.78, 0.68, 0.6) * glow * (0.75 + 6.0 * (0.815 - p.x)), cover(pot2, px));

  // The sill, on which the cat lies.
  let ledge = plate(p - vec2f(-0.1, SILL - 0.017), vec2f(0.475, 0.017)) - 0.002;
  col *= 1.0 - 0.4 * smoothstep(0.05, 0.0, SILL - 0.034 - p.y) * step(p.y, SILL - 0.034) * step(abs(p.x + 0.1), 0.475);
  let plank = wood(p * vec2f(0.8, 1.0), vec3f(0.42, 0.24, 0.15), vec3f(0.66, 0.42, 0.27)) * glow;
  col = mix(col, plank * (0.72 + 0.75 * smoothstep(SILL - 0.012, SILL - 0.004, p.y)), cover(ledge, px));
  for (var i = 0; i < 11; i++) {
    let n = f32(i);
    let a = (n - 5.0) * 0.27 + 0.12 * (rand(i, 90) - 0.5);
    let long = 0.085 + 0.055 * rand(i, 91);
    let sway = 0.005 * sin(t * 0.6 + n);
    let from_ = vec2f(-0.405 + 0.02 * sin(a), SILL + 0.062);
    let to = from_ + vec2f(sin(a) * long * 1.05 + sway, cos(a) * long * 1.15 - 0.03 * a * a);
    let l = leaf(p, from_, to, 0.0165);
    let tone = mix(vec3f(0.13, 0.3, 0.2), vec3f(0.3, 0.48, 0.25), rand(i, 92));
    col = mix(col, tone * (glow + vec3f(0.02, 0.03, 0.06)) * (0.85 + 0.35 * step(0.0, l.y) - 0.35 * exp(-abs(l.y) * 14.0)) * 1.25, cover(l.x, px));
  }
  let pot = max(abs(p.x + 0.405) - 0.042 + (SILL + 0.068 - p.y) * 0.2, max(p.y - SILL - 0.068, SILL - p.y));
  let band1 = step(abs(p.y - SILL - 0.036), 0.007) * (0.5 + 0.5 * sin(p.x * 420.0));
  col = mix(col, mix(vec3f(0.66, 0.34, 0.23), vec3f(0.92, 0.78, 0.62), band1 * 0.7) * glow * (0.85 - 7.0 * (p.x + 0.405)), cover(pot, px));

  // The desk.
  if (p.y < DESK + px) {
    let deep = 0.32 / (DESK - p.y + 0.32);
    let g = vec2f(p.x * deep, deep * 1.3);
    let shine = 1.0 + 0.35 * exp(-pow((p.x + 0.62) * 3.0, 2.0));
    var desk = wood(g, vec3f(0.24, 0.145, 0.1), vec3f(0.45, 0.29, 0.2)) * (glow * shine + WARM * 0.07);
    // The window lies on it as a cold shine.
    desk += mix(vec3f(0.3, 0.28, 0.4), vec3f(0.08, 0.1, 0.22), uniforms.weather.y) * 0.17 * smoothstep(0.46, 0.2, abs(p.x + 0.1)) * exp(-(DESK - p.y) * 7.0);
    col = mix(col, desk, cover(p.y - DESK, px));
    let front = p.y + 0.7;
    col = mix(col, col * 0.42, cover(front, px));
  }
  col *= 1.0 - 0.45 * exp(-abs(p.y - DESK) * 90.0) * step(DESK, p.y);

  // The lamp: foot, stem and a shade that glows.
  let foot = length((p - vec2f(-0.655, -0.262)) * vec2f(1.0, 3.2)) - 0.062;
  col *= 1.0 - 0.5 * exp(-max(foot, 0.0) * 34.0) * step(p.y, DESK);
  col = mix(col, vec3f(0.5, 0.3, 0.16) * (0.45 + 1.7 * exp(-pow((p.x + 0.672) * 34.0, 2.0))), cover(foot, px));
  let stem = max(abs(p.x + 0.655) - 0.0052, max(p.y - 0.05, -0.262 - p.y));
  col = mix(col, vec3f(0.72, 0.46, 0.24) * (0.4 + 1.1 * step(p.x, -0.6545)), cover(stem, px));
  let sq = p - LAMP;
  let hood = max(abs(sq.x) - (0.098 - (sq.y + 0.055) * 0.42), abs(sq.y) - 0.062);
  let ribs = 0.95 + 0.05 * sin(sq.x / (0.098 - (sq.y + 0.055) * 0.42) * 26.0);
  let inner = exp(-dot(sq * vec2f(7.5, 9.0), sq * vec2f(7.5, 9.0)) * 0.9);
  col += WARM * exp(-length(sq * vec2f(0.8, 1.0)) * 6.5) * 0.24 * warmth();
  col = mix(col, (mix(vec3f(0.95, 0.5, 0.24), vec3f(1.0, 0.7, 0.4), inner) * (0.62 + 0.62 * inner)) * ribs * warmth(), cover(hood, px));
  col += vec3f(1.0, 0.8, 0.5) * exp(-abs(sq.y + 0.062) * 200.0) * step(abs(sq.x), 0.1) * 0.35;

  // Books, a cup with steam, and a notebook with a pencil.
  for (var i = 0; i < 3; i++) {
    let n = f32(i);
    let q = p - vec2f(-0.43 + 0.012 * (rand(i, 95) - 0.5) * 2.0, -0.35 + 0.0255 * n);
    let d = plate(q, vec2f(0.093 - 0.008 * n, 0.0118)) - 0.001;
    if (i == 0) {
      col *= 1.0 - 0.45 * exp(-max(plate(q + vec2f(-0.008, 0.01), vec2f(0.095, 0.012)), 0.0) * 46.0);
    }
    let own = select(select(vec3f(0.62, 0.27, 0.22), vec3f(0.24, 0.36, 0.38), i == 1), vec3f(0.74, 0.56, 0.33), i == 2);
    let leafs = step(0.055, q.x) * step(abs(q.y), 0.0082);
    col = mix(col, mix(own, vec3f(0.92, 0.84, 0.7) * (0.85 + 0.15 * sin(q.y * 2200.0)), leafs) * glow * (0.85 + 22.0 * q.y) * 1.15, cover(d, px));
  }
  let cq = p - vec2f(-0.21, -0.322);
  col *= 1.0 - 0.45 * exp(-max(length((cq + vec2f(-0.012, 0.043)) * vec2f(1.0, 2.6)) - 0.036, 0.0) * 50.0);
  let ear = abs(length((cq - vec2f(0.04, 0.0)) * vec2f(1.0, 0.9)) - 0.018) - 0.0045;
  let mug = max(abs(cq.x) - 0.036 + 0.05 * max(-cq.y - 0.02, 0.0), max(length(cq * vec2f(0.32, 1.0) - vec2f(0.0, 0.003)) - 0.0405, cq.y - 0.034));
  let glaze = mix(vec3f(0.86, 0.79, 0.7), hue(0), 0.22);
  col = mix(col, glaze * glow * 1.05, cover(ear, px));
  col = mix(col, glaze * glow * (1.2 - 11.0 * cq.x) * mix(1.0, 0.75, step(abs(cq.y + 0.012), 0.005)), cover(mug, px));
  let lip = length((cq - vec2f(0.0, 0.034)) * vec2f(1.0, 3.5)) - 0.036;
  col = mix(col, glaze * glow * 0.95, cover(lip, px));
  col = mix(col, vec3f(0.17, 0.08, 0.045) * (glow + 0.25), cover(lip + 0.004, px));
  let sy = cq.y - 0.045;
  if (sy > 0.0 && sy < 0.2) {
    let curl = cq.x + 0.013 * sin(sy * 34.0 - t * 1.1) * smoothstep(0.0, 0.1, sy) + 0.01 * sin(t * 0.31);
    let steam = smoothstep(0.34, 0.75, cloud(vec2f(curl * 42.0, sy * 17.0 - t * 0.55))) * exp(-pow(curl / (0.014 + 0.13 * sy), 2.0)) * smoothstep(0.0, 0.03, sy) * smoothstep(0.2, 0.03, sy);
    col += (vec3f(0.42, 0.34, 0.3) + glow * 0.2) * steam * 0.5;
  }
  let nq = vec2f(p.x - 0.035 - (p.y + 0.4) * 0.2, (p.y + 0.4));
  let page = plate(nq, vec2f(0.125, 0.052)) - 0.002;
  col *= 1.0 - 0.3 * exp(-max(page, 0.0) * 60.0);
  let fold_ = 0.86 + 0.14 * smoothstep(0.0, 0.03, abs(nq.x));
  let rows = step(abs(fract(nq.y * 95.0) - 0.5), 0.09) * step(abs(abs(nq.x) - 0.062), 0.046) * step(0.35, noise(vec2f(nq.x * 60.0, floor(nq.y * 95.0) * 3.0)));
  col = mix(col, mix(vec3f(0.93, 0.85, 0.72), vec3f(0.36, 0.3, 0.42), rows * 0.65) * fold_ * glow * 0.98, cover(page, px));
  let pen = limb(p, vec2f(0.075, -0.432), vec2f(0.165, -0.375), 0.0042, 0.0042);
  col = mix(col, vec3f(0.95, 0.62, 0.2) * glow * 1.15, cover(pen, px));

  // The record player: a box of wood, the plate, the record with its label, the arm.
  let bq = p - DISC;
  let slope = 1.0 + 0.55 * (-bq.y);
  let top = plate(vec2f(bq.x / slope, bq.y), vec2f(0.215, 0.083)) - 0.006;
  let face = plate(bq - vec2f(0.0, -0.101), vec2f(0.227, 0.022)) - 0.005;
  col *= 1.0 - 0.5 * exp(-max(plate(bq + vec2f(-0.01, 0.045), vec2f(0.235, 0.085)), 0.0) * 32.0);
  col = mix(col, wood(p * vec2f(0.9, 0.7), vec3f(0.34, 0.17, 0.09), vec3f(0.56, 0.32, 0.18)) * glow * 0.95, cover(face, px));
  col = mix(col, mix(vec3f(0.17, 0.14, 0.14), vec3f(0.24, 0.19, 0.18), smoothstep(-0.08, 0.08, bq.y)) * (glow + 0.12), cover(top, px));
  col += WARM * 0.12 * exp(-abs(top) * 260.0) * step(0.0, bq.y + 0.06);
  let knob = length(bq - vec2f(-0.18, -0.101)) - 0.007;
  col = mix(col, vec3f(0.7, 0.5, 0.3), cover(knob, px));
  col += hue(0) * exp(-length(bq - vec2f(-0.155, -0.101)) * 260.0) * (0.6 + 0.9 * uniforms.now.w);
  let e = vec2f(bq.x + 0.03, (bq.y - 0.004) * 2.45);
  let r = length(e);
  let soft = px * 1.8;
  col = mix(col, vec3f(0.34, 0.31, 0.3) * (glow + 0.12), cover(r - 0.176, soft));
  if (r < 0.172) {
    let angle = atan2(e.y, e.x);
    let wedge = pow(abs(cos(angle - 2.45)), 26.0) * 0.55 + pow(abs(cos(angle - 0.55)), 30.0) * 0.24;
    let ring = 0.75 + 0.25 * sin(r * 1500.0 * clamp(0.0007 / px, 0.0, 1.0)) ;
    var disc = vec3f(0.018, 0.016, 0.019) + (glow * 0.62 + vec3f(0.05)) * wedge * ring * (0.8 + 0.5 * noise(vec2f(r * 190.0, 1.0)));
    if (r < 0.058) {
      let c = cos(uniforms.now.z);
      let s = sin(uniforms.now.z);
      let u = vec2f(e.x * c + e.y * s, -e.x * s + e.y * c) / 0.058;
      disc = art(vec2f(u.x, -u.y) * 0.5 + 0.5) * (glow * 1.5 + 0.22);
      disc = mix(disc, vec3f(0.75, 0.66, 0.55), cover(r - 0.0045, soft));
    }
    col = mix(col, disc, cover(r - 0.17, soft));
  }
  let pivot = bq - vec2f(0.183, 0.052);
  col = mix(col, vec3f(0.5, 0.42, 0.36) * (glow + 0.2), cover(length(pivot * vec2f(1.0, 1.7)) - 0.021, px));
  let arm1 = limb(bq, vec2f(0.183, 0.058), vec2f(0.145, -0.03), 0.0035, 0.0028);
  let arm2 = limb(bq, vec2f(0.145, -0.03), vec2f(0.1, -0.049), 0.0028, 0.0026);
  let headshell = limb(bq, vec2f(0.112, -0.0445), vec2f(0.09, -0.053), 0.007, 0.0058);
  col = mix(col, vec3f(0.86, 0.75, 0.64) * (glow + 0.16), cover(min(arm1, arm2), px));
  col = mix(col, vec3f(0.07, 0.055, 0.06) + glow * 0.08, cover(headshell, px));

  // The sleeve leans on the wall behind it.
  let vq = p - vec2f(0.545, -0.0915);
  let paper = plate(vec2f(vq.x + vq.y * 0.035, vq.y), vec2f(0.112, 0.112));
  let hidden = step(DESK - 0.004, p.y);
  col *= 1.0 - 0.5 * exp(-max(paper, 0.0) * 40.0) * step(0.0, paper) * step(DESK, p.y);
  if (paper < px && hidden > 0.0) {
    let q = vec2f(vq.x + vq.y * 0.035, -vq.y) / 0.224 + 0.5;
    let worn = smoothstep(-0.0025, 0.0, paper) * 0.12;
    col = mix(col, art(q) * (glow * 1.7 + 0.2) + worn * glow, cover(paper, px));
    col += WARM * 0.05 * exp(-pow((q.x - q.y + 0.2) * 4.0, 2.0));
  }

  // Dust in the light of the lamp.
  for (var k = 0; k < 2; k++) {
    let grid = 9.0 + 6.0 * f32(k);
    let g = (p + vec2f(0.02 * sin(t * 0.13 + f32(k)), -t * 0.006)) * grid;
    let c = vec2i(floor(g));
    let h = rand(c.x + 30 * k, c.y);
    if (h > 0.55) {
      let d = length(g - vec2f(c) - 0.25 - 0.5 * vec2f(rand(c.y, c.x), h)) / grid;
      col += WARM * exp(-d * d / 1.6e-6) * 0.5 * exp(-length(p - LAMP) * 4.5) * (0.5 + 0.5 * sin(t * 0.6 + h * 40.0));
    }
  }
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.7;
  col = 1.0 - exp(-col * 1.75);
  col = max(mix(vec3f(dot(col, vec3f(0.3, 0.59, 0.11))), col, 1.02), vec3f(0.0));
  col += (rand(i32(uv.x * 1400.0), i32(uv.y * 1400.0) + i32(t * 12.0) * 31) - 0.5) / 95.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}

fn shade(at: vec2f) -> vec4f {
  let uv = uniforms.box.xy + at * uniforms.box.zw;
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  return whole(vec2f((uv.x - 0.5) * shape(), 0.5 - uv.y), uv, px);
}
`;

/** Without the cover: paper in its colors. */
export const roomShader = `${picture}
fn art(q: vec2f) -> vec3f {
  let rings = 0.5 + 0.5 * sin(length(q - vec2f(0.5)) * 30.0);
  return mix(mix(uniforms.one.rgb, uniforms.two.rgb, q.y), uniforms.three.rgb, rings * 0.35) * 0.5;
}
`;

/** For the sleeve and the label, laid around the picture of the cover. */
export const coverShader = `${picture}
fn art(q: vec2f) -> vec3f {
  let c = sample_content(clamp(q, vec2f(0.003), vec2f(0.997))).rgb;
  return c * (0.45 + 0.55 * c);
}
`;
