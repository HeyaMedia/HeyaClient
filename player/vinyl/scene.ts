/**
 * A record player seen from very near, in a room at night. The table, the
 * record and the sleeve lie where a real camera would see them. The grooves
 * hold the waveform of the song, and the needle stands where the song is.
 * Drawn again for the parts that show the cover, as the main stage is.
 */
const picture = /* wgsl */ `
struct Uniforms {
  box: vec4f,
  view: vec4f,
  now: vec4f,
  sound: vec4f,
  arm: vec4f,
  look: vec4f,
  peaks: array<vec4f, 32>,
  one: vec4f,
  two: vec4f,
  three: vec4f,
};

const LENS = 1.35;
const DISC = vec3f(0.12, 0.0, 0.36);
const LABEL = 0.335;
const FIRST = 0.955;
const LAST = 0.43;
const PIVOT = vec3f(1.2, 0.2, 1.06);
const WALL = 2.5;
const SLEEVE = vec4f(-1.12, 1.62, 0.98, 0.17);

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
fn shape() -> f32 {
  return select(nsh.size.x / max(nsh.size.y, 1.0), uniforms.view.x, uniforms.view.x > 0.0);
}
fn loud(u: f32) -> f32 {
  let x = clamp(u, 0.0, 1.0) * 127.0;
  let i = i32(floor(x));
  let j = min(i + 1, 127);
  return mix(uniforms.peaks[i / 4][i % 4], uniforms.peaks[j / 4][j % 4], fract(x));
}

struct Camera { eye: vec3f, right: vec3f, up: vec3f, ahead: vec3f };
fn camera() -> Camera {
  var c: Camera;
  c.eye = vec3f(uniforms.look.x, 1.02 + uniforms.look.y, -1.5 + uniforms.look.z);
  let aim = vec3f(uniforms.look.x * 0.35 + 0.03, 0.34 - 0.12, 0.86);
  c.ahead = normalize(aim - c.eye);
  c.right = normalize(cross(vec3f(0.0, 1.0, 0.0), c.ahead));
  c.up = cross(c.ahead, c.right);
  return c;
}
// Where a point of the room is in the picture, and how far away.
fn seen(c: Camera, at: vec3f) -> vec3f {
  let d = at - c.eye;
  let z = max(dot(d, c.ahead), 0.05);
  return vec3f(dot(d, c.right) / z * LENS, dot(d, c.up) / z * LENS, z);
}

// The lamp stands at the left behind the player, a second light at the right.
const LAMP = vec3f(-1.0, 1.25, 2.0);
const OTHER = vec3f(1.9, 1.0, 1.5);
fn warm() -> vec3f {
  return mix(vec3f(1.0, 0.7, 0.4), uniforms.one.rgb, 0.3) * (0.92 + 0.14 * uniforms.sound.w);
}
fn cool() -> vec3f {
  return mix(uniforms.two.rgb, uniforms.three.rgb, 0.3) * (0.75 + 0.35 * uniforms.sound.w);
}

struct Rod { d: f32, side: f32, along: f32 };
// A round bar between two points of the picture, thicker where it is nearer.
fn rod(p: vec2f, a: vec3f, b: vec3f, thick: f32) -> Rod {
  let ab = b.xy - a.xy;
  let l = max(length(ab), 1e-4);
  let u = clamp(dot(p - a.xy, ab) / (l * l), 0.0, 1.0);
  let w = thick * LENS / mix(a.z, b.z, u);
  let off = p - a.xy - ab * u;
  var r: Rod;
  r.d = length(off) - w;
  r.side = dot(off, vec2f(-ab.y, ab.x) / l) / w;
  r.along = u;
  return r;
}
fn metal(side: f32, along: f32) -> vec3f {
  let n = clamp(side, -1.0, 1.0);
  let shine = exp(-pow((n - 0.42) * 5.0, 2.0)) + 0.35 * exp(-pow((n + 0.5) * 6.0, 2.0));
  let base = vec3f(0.05, 0.052, 0.06) + warm() * 0.17 * (0.5 + 0.5 * n) + cool() * 0.12 * (0.5 - 0.5 * n);
  return base + warm() * shine * 0.95 + vec3f(1.0) * pow(shine, 6.0) * 0.4;
}
fn flat_shadow(q: vec2f, a: vec2f, b: vec2f, w: f32, soft: f32) -> f32 {
  let ab = b - a;
  let u = clamp(dot(q - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
  return 1.0 - smoothstep(w - soft, w + soft, length(q - a - ab * u));
}

// The black disc. q is its place from the middle, in radii.
fn disc(q: vec2f, at: vec3f, eye: vec3f, px: f32, turn: f32) -> vec3f {
  let r = length(q);
  let u = (FIRST - r) / (FIRST - LAST);
  let angle = atan2(q.y, q.x) - turn;
  let groove = step(0.0, u) * step(u, 1.0);
  let level = loud(u) * groove;
  // Fine grooves. The louder the song is there, the more they swing.
  let count = 210.0;
  let swing = level * (0.35 * sin(angle * 97.0 + r * 900.0) + 0.3 * sin(angle * 41.0 - r * 370.0));
  let line = 0.5 + 0.5 * sin((r * count + swing) * 6.2832);
  let fine = clamp(1.3 - px * count * 1.7, 0.0, 1.0);
  let v = normalize(eye - at);
  // A groove shines where it lies across the light, so two wedges stand still on it.
  let way = vec3f(-q.y / r, 0.0, q.x / r);
  let h1 = normalize(normalize(LAMP - at) + v);
  let h2 = normalize(normalize(OTHER - at) + v);
  let t1 = dot(way, h1);
  let t2 = dot(way, h2);
  // Each ring leans a little differently, which breaks the wedge into threads.
  let ring = floor(r * 118.0);
  let lean = (rand(i32(ring), 3) - 0.5) * 0.05;
  // The disc is never quite flat: the light sways with each turn.
  let warp = 0.022 * sin(angle * 2.0 + 1.0) + 0.012 * sin(angle * 5.0);
  let s1 = pow(max(1.0 - pow(t1 + lean + warp, 2.0), 0.0), 130.0) + 0.13 * pow(max(1.0 - t1 * t1, 0.0), 12.0);
  let s2 = pow(max(1.0 - pow(t2 - lean + warp, 2.0), 0.0), 170.0) + 0.12 * pow(max(1.0 - t2 * t2, 0.0), 14.0);
  // Loud parts of the song are rougher and catch more light: one sees the song in the record.
  let rough = mix(0.16, 0.22 + 1.1 * level, groove) * mix(1.0, 0.45 + 1.1 * line, fine * groove);
  let lift = 1.0 / (0.55 + 0.4 * dot(LAMP - at, LAMP - at));
  var col = vec3f(0.006, 0.006, 0.008) + (warm() * 0.012 + cool() * 0.01) * (0.6 + level);
  col += warm() * s1 * rough * lift * 1.9;
  col += cool() * s2 * rough * 0.62;
  // What was just played still glows behind the needle.
  let done = uniforms.arm.w;
  let since = fract((atan2(q.y, q.x) - atan2(uniforms.arm.y, uniforms.arm.x)) / 6.2832);
  let near = exp(-abs(u - done) * 46.0);
  col += mix(uniforms.one.rgb, uniforms.three.rgb, since) * near * groove * exp(-since * 4.2) * (0.05 + 0.6 * level * uniforms.sound.x + 0.24 * uniforms.sound.w) * (0.35 + 0.9 * line) * uniforms.now.w;
  // The smooth rings at the edge and before the label.
  let edge = smoothstep(0.975, 0.995, r);
  col += (warm() * 0.3 * pow(max(1.0 - t1 * t1, 0.0), 26.0) + cool() * 0.18 * pow(max(1.0 - t2 * t2, 0.0), 26.0)) * edge;
  // Dust lies on it and turns with it.
  let g = vec2f(cos(-turn) * q.x - sin(-turn) * q.y, sin(-turn) * q.x + cos(-turn) * q.y) * 34.0;
  let c = vec2i(floor(g));
  let h = rand(c.x, c.y);
  if (h > 0.8) {
    let d = length(g - vec2f(c) - 0.25 - 0.5 * vec2f(rand(c.y, c.x), fract(h * 71.0))) / 34.0;
    col += (warm() + cool() * 0.5) * exp(-d * d / (3e-6 + px * px * 0.4)) * (h - 0.78) * (0.35 + 1.6 * s1);
  }
  return col;
}

fn label(q: vec2f, turn: f32, px: f32) -> vec3f {
  let c = cos(turn);
  let s = sin(turn);
  let e = vec2f(q.x * c + q.y * s, -q.x * s + q.y * c) / LABEL;
  let r = length(q);
  var col = art(vec2f(e.x, -e.y) * 0.5 + 0.5, 1.0);
  let sheen = 0.32 + 0.3 * noise(e * 60.0 + 9.0) * 0.3;
  col = col * (sheen + 0.35) * (warm() * 0.72 + cool() * 0.24 + 0.1);
  // Paper is pressed at two rings.
  col *= 1.0 - 0.35 * exp(-pow((r - LABEL * 0.86) / 0.004, 2.0)) - 0.5 * exp(-pow((r - LABEL) / 0.007, 2.0));
  col += warm() * 0.12 * exp(-pow((r - LABEL * 0.86 - 0.005) / 0.003, 2.0));
  // The pin in the middle.
  let pin = cover(r - 0.021, px);
  let side = clamp(q.x / 0.021, -1.0, 1.0);
  col = mix(col, metal(-side, 0.0) * (0.5 + 0.7 * step(0.0, q.y)), pin);
  col *= 1.0 - 0.6 * exp(-pow((r - 0.026) / 0.006, 2.0)) * (1.0 - pin);
  return col;
}

// The room behind, out of focus.
fn room(d: vec3f, eye: vec3f) -> vec3f {
  let u = (WALL - eye.z) / max(d.z, 0.05);
  let w = eye + d * u;
  let shine = exp(-length((w.xy - vec2f(LAMP.x - 0.45, 1.05)) * vec2f(0.8, 1.0)) * 1.15);
  var col = vec3f(0.011, 0.01, 0.016) + warm() * shine * 0.42;
  col += cool() * 0.2 * exp(-length((w.xy - vec2f(2.0, 0.9)) * vec2f(0.75, 1.0)) * 1.2);
  // Small lamps far away become soft discs.
  for (var i = 0; i < 9; i++) {
    let h = rand(i, 31);
    let at = vec2f(-0.15 + 2.5 * rand(i, 33), 0.35 + 0.85 * h);
    let size = 0.05 + 0.055 * rand(i, 35);
    let l = length(w.xy - at);
    let k = i % 3;
    let own = select(select(uniforms.three.rgb, uniforms.two.rgb, k == 1), uniforms.one.rgb, k == 0);
    let part = cover(l - size, 0.012) * (0.55 + 0.45 * smoothstep(0.5, 1.0, l / size));
    let live = 0.45 + 0.8 * select(uniforms.sound.z, uniforms.sound.y, k == 1) + 0.25 * sin(uniforms.now.x * 0.3 + h * 20.0);
    col += own * part * 0.17 * live;
  }
  return col;
}

fn wood(q: vec2f) -> vec3f {
  let ring = noise(vec2f(q.x * 1.3 + 4.0, q.y * 17.0 + 0.7 * noise(q * vec2f(1.1, 3.0))));
  let fine = noise(vec2f(q.x * 6.0, q.y * 130.0));
  return mix(vec3f(0.075, 0.034, 0.016), vec3f(0.2, 0.095, 0.042), ring * 0.7 + fine * 0.3);
}

fn whole(p0: vec2f, uv: vec2f, px0: f32) -> vec4f {
  let zoom = clamp(shape() / 1.6, 0.56, 1.15);
  // A narrow box looks more to the right, where the needle is.
  let p = vec2f(p0.x / zoom + 0.25 * clamp((1.4 - shape()) / 0.8, 0.0, 1.0), p0.y / zoom + 0.05 * (1.0 / zoom - 1.0));
  let px = px0 / zoom;
  let c = camera();
  let d = normalize(c.ahead * LENS + c.right * p.x + c.up * p.y);
  let turn = uniforms.now.z;
  var col = room(d, c.eye);
  // The table with the player.
  let far = -c.eye.y / min(d.y, -0.0001);
  let at = c.eye + d * far;
  if (d.y < -0.001 && at.z < WALL) {
    let q = at.xz - DISC.xz;
    let r = length(q);
    let step_ = px * far / LENS;
    // Across the look a point covers less than along it.
    let soft = step_ * mix(1.0, 1.0 / max(-d.y, 0.15), abs(q.y) / max(r, 0.001));
    let falls = 1.0 / (0.6 + 0.62 * dot(at - LAMP, at - LAMP));
    let shade_ = 0.55 + 0.45 * smoothstep(0.98, 1.45, r);
    var ground = wood(at.xz) * (warm() * 1.5 * falls + cool() * 0.32 / (0.5 + dot(at - OTHER, at - OTHER)) + 0.02) * shade_;
    ground += warm() * 0.05 * pow(noise(vec2f(at.x * 3.0, at.z * 90.0)), 3.0) * falls;
    // The rim of the platter with its dots, which stand still at the right speed.
    let rim = cover(r - 1.075, soft);
    let dots = smoothstep(0.32, 0.18, length(vec2f(fract((atan2(q.y, q.x) - turn) * 28.65) - 0.5, (r - 1.045) * 22.0)));
    let across = vec3f(-q.y / max(r, 0.01), 0.0, q.x / max(r, 0.01));
    let glint = pow(max(1.0 - pow(dot(across, normalize(normalize(LAMP - at) + normalize(c.eye - at))), 2.0), 0.0), 40.0);
    let ring = vec3f(0.035, 0.036, 0.042) + warm() * (0.07 + 0.9 * glint) * falls * 1.3 + cool() * 0.05 + dots * (warm() * 0.24 + 0.02);
    ground = mix(ground, ring, rim);
    let top = cover(r - 1.0, soft);
    if (top > 0.0) {
      var black = disc(q, at, c.eye, step_, turn);
      if (r < LABEL + soft) {
        black = mix(black, label(q, turn, step_), cover(r - LABEL, soft));
      }
      ground = mix(ground, black, top);
    }
    // The shadow of the arm lies away from the lamp, and comes nearer as the needle goes down.
    let needle = uniforms.arm.xy;
    let lift = uniforms.arm.z;
    let shift = vec2f(0.07, -0.08);
    let dark = flat_shadow(q, needle + shift * (0.35 + lift * 5.0), PIVOT.xz - DISC.xz + shift * 2.6, 0.022, 0.016 + lift * 0.1);
    let head = flat_shadow(q, needle + shift * (0.2 + lift * 5.0), needle + normalize(PIVOT.xz - DISC.xz - needle) * 0.17 + shift * 0.8, 0.05, 0.025 + lift * 0.1);
    ground *= 1.0 - 0.72 * max(dark, head);
    col = mix(col, ground, smoothstep(WALL, WALL - 0.12, at.z));
  }
  // The sleeve leans against the wall.
  let n = normalize(vec3f(0.0, SLEEVE.w, -1.0));
  let base = vec3f(SLEEVE.x, 0.0, SLEEVE.y);
  let k = dot(base - c.eye, n) / min(dot(d, n), -0.001);
  if (k > 0.0) {
    let h = c.eye + d * k - base;
    let e = vec2f(h.x, h.y / 0.986) / SLEEVE.z;
    let away = max(abs(e.x - 0.5), abs(e.y - 0.5)) - 0.5;
    let soft = px * k / LENS / SLEEVE.z;
    // It takes light from the room behind it.
    let shadow = exp(-max(away, 0.0) * 9.0) * step(0.0, away);
    col *= 1.0 - 0.4 * shadow;
    if (away < soft) {
      let face = art(vec2f(e.x, 1.0 - e.y), 0.0);
      let lit = (0.34 + 0.62 * exp(-length(e - vec2f(0.12, 1.05)) * 1.15)) * (0.55 + 0.45 * smoothstep(-0.02, 0.16, e.y));
      var paper = face * (warm() * 0.8 + 0.18 + cool() * 0.12) * lit * 1.25;
      // Worn at the edges, and a ring where the record presses from inside.
      let worn = smoothstep(-0.016, 0.0, away) * (0.4 + 0.6 * noise(e * 70.0));
      paper += warm() * worn * 0.16;
      let press = length(e - 0.5) - 0.468;
      paper *= 1.0 + 0.05 * exp(-press * press * 16000.0) * (0.4 + noise(e * 14.0));
      paper += warm() * 0.05 * exp(-pow((e.x + e.y - 1.32) * 3.4, 2.0));
      col = mix(col, paper, cover(away, soft));
    }
  }

  // The arm: a base, a bar with a weight behind, and the head with the needle.
  let tip = vec3f(DISC.x + uniforms.arm.x, uniforms.arm.z, DISC.z + uniforms.arm.y);
  let flat_ = normalize(vec3f(PIVOT.x - tip.x, 0.0, PIVOT.z - tip.z));
  let bend = tip + flat_ * 0.19 + vec3f(0.0, 0.065, 0.0);
  let nose = tip + flat_ * -0.025 + vec3f(0.0, 0.045, 0.0);
  let rear = PIVOT + flat_ * 0.3 + vec3f(0.0, 0.035, 0.0);
  let foot = seen(c, vec3f(PIVOT.x, 0.0, PIVOT.z));
  let hub = seen(c, PIVOT);
  let b1 = rod(p, foot, hub, 0.105);
  let b1c = metal(b1.side * 0.9, 0.0) * 0.36 * (0.6 + 0.4 * b1.along);
  col = mix(col, b1c, cover(b1.d, px));
  let ball = length(p - hub.xy) - 0.075 * LENS / hub.z;
  let bn = (p - hub.xy) / (0.075 * LENS / hub.z);
  col = mix(col, metal(dot(bn, vec2f(-0.6, 0.8)), 0.0) * 0.75, cover(ball, px));
  let weight = rod(p, seen(c, mix(PIVOT, rear, 0.45)), seen(c, rear), 0.062);
  col = mix(col, metal(weight.side, 0.0) * (0.55 + 0.35 * step(0.12, fract(weight.along * 6.0))), cover(weight.d, px));
  let bar = rod(p, seen(c, PIVOT), seen(c, bend), 0.0165);
  col = mix(col, metal(bar.side, bar.along), cover(bar.d, px));
  let neck = rod(p, seen(c, mix(bend, PIVOT, 0.045)), seen(c, bend), 0.026);
  col = mix(col, metal(neck.side, 0.0) * 0.8, cover(neck.d, px));
  let a = seen(c, bend);
  let b = seen(c, nose);
  // The head is flat and black, with a line in a color of the cover.
  let shell = rod(p, a, b, 0.043);
  let black = vec3f(0.016, 0.016, 0.02) + warm() * 0.36 * exp(-pow((shell.side - 0.8) * 4.5, 2.0)) + cool() * 0.12 * exp(-pow((shell.side + 0.85) * 5.0, 2.0)) + warm() * 0.05;
  col = mix(col, black, cover(shell.d, px));
  let stripe = rod(p, mix(a, b, 0.3), mix(a, b, 0.86), 0.008);
  col = mix(col, uniforms.one.rgb * (0.55 + 0.6 * uniforms.sound.w), cover(stripe.d, px));
  let body = rod(p, seen(c, nose + flat_ * 0.055 - vec3f(0.0, 0.012, 0.0)), seen(c, tip + flat_ * 0.028 + vec3f(0.0, 0.017, 0.0)), 0.021);
  col = mix(col, mix(uniforms.three.rgb, uniforms.one.rgb, 0.4) * 0.22 + warm() * 0.3 * exp(-pow((body.side - 0.5) * 4.0, 2.0)), cover(body.d, px));
  let pick = rod(p, seen(c, tip + flat_ * 0.03 + vec3f(0.0, 0.016, 0.0)), seen(c, tip), 0.0042);
  col = mix(col, metal(pick.side, 0.0) * 1.2, cover(pick.d, px));
  let point_ = seen(c, tip);
  let spot = length(p - point_.xy);
  col += mix(uniforms.one.rgb, vec3f(1.0), 0.4) * exp(-spot * 70.0) * (0.12 + 0.75 * uniforms.sound.w) * uniforms.now.w;
  let grip = rod(p, a, seen(c, bend + vec3f(-flat_.z, 0.03, flat_.x) * -0.13), 0.007);
  col = mix(col, metal(grip.side, 0.0), cover(grip.d, px));

  // Dust floats in the light of the lamp.
  for (var i = 0; i < 3; i++) {
    let grid = 5.5 + 3.2 * f32(i);
    let t = uniforms.now.x * (0.014 + 0.006 * f32(i));
    let g = (p + vec2f(0.05 * sin(uniforms.now.x * 0.11 + f32(i) * 2.0) + t * 0.6, -t + 0.03 * sin(uniforms.now.x * 0.17 + p.x * 3.0))) * grid;
    let cell = vec2i(floor(g));
    let h = rand(cell.x + 50 * i, cell.y);
    if (h < 0.45) {
      continue;
    }
    let m = length(g - vec2f(cell) - 0.25 - 0.5 * vec2f(rand(cell.y, cell.x + i), fract(h * 57.0))) / grid;
    let size = 0.0014 + 0.0045 * pow(rand(cell.x, cell.y + 9 * i), 4.0);
    let beam = exp(-length(p - vec2f(-0.55, 0.3)) * 1.5);
    let glint = 0.5 + 0.5 * sin(uniforms.now.x * (0.4 + h) + h * 50.0);
    col += warm() * cover(m - size, size * 0.6 + px) * beam * glint * 0.5 * (0.0024 / (size + 0.0012));
  }
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.85;
  col = 1.0 - exp(-col * 2.0);
  col += (rand(i32(uv.x * 2048.0), i32(uv.y * 2048.0)) - 0.5) / 210.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}

fn shade(at: vec2f) -> vec4f {
  let uv = uniforms.box.xy + at * uniforms.box.zw;
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  return whole(vec2f((uv.x - 0.5) * shape(), 0.5 - uv.y), uv, px);
}
`;

/** Without the cover: paper in its colors. */
export const vinylShader = `${picture}
fn art(q: vec2f, disc_: f32) -> vec3f {
  let rings = 0.5 + 0.5 * sin(length(q - vec2f(0.5)) * 34.0);
  return mix(mix(uniforms.one.rgb, uniforms.two.rgb, q.y), uniforms.three.rgb, rings * 0.35) * 0.55;
}
`;

/** For the sleeve and the label, laid around the picture of the cover. */
export const paperShader = `${picture}
fn art(q: vec2f, disc_: f32) -> vec3f {
  let c = sample_content(clamp(q, vec2f(0.003), vec2f(0.997))).rgb;
  return c * (0.45 + 0.55 * c);
}
`;
