/**
 * An aquarium in the evening: sand under moving light, plants, a small ruin and
 * fish whose colors shine by themselves. All shapes are formulas of our own.
 */
export const aquariumShader = /* wgsl */ `
struct Uniforms {
  fish: array<vec4f, 90>,
  bubbles: array<vec4f, 28>,
  now: vec4f,
  sound: vec4f,
  tank: vec4f,
  one: vec4f,
  two: vec4f,
  three: vec4f,
};

const RUIN = -0.33;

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

// The net of light that waves throw on what lies below.
fn net(p: vec2f) -> f32 {
  let t = uniforms.now.x;
  let bend = vec2f(noise(p * 0.9 + vec2f(t * 0.21, 3.0)), noise(p * 0.9 + vec2f(5.0, -t * 0.19))) * 1.5;
  let a = abs(noise(p * 1.5 + bend + vec2f(t * 0.13, 0.0)) * 2.0 - 1.0);
  let b = abs(noise(p * 2.1 - bend + vec2f(0.0, t * 0.17) + 11.0) * 2.0 - 1.0);
  return pow(1.0 - a, 4.5) * 0.62 + pow(1.0 - b, 6.0) * 0.5;
}

fn lamp() -> vec3f {
  return mix(vec3f(0.95, 1.0, 0.92), vec3f(0.3, 0.48, 1.0), uniforms.tank.x) * (1.12 - 0.42 * uniforms.tank.x);
}
fn water(p: vec2f) -> vec3f {
  let up = clamp(p.y + 0.5, 0.0, 1.0);
  let day = mix(vec3f(0.012, 0.13, 0.2), vec3f(0.06, 0.46, 0.54), pow(up, 1.25));
  let late = mix(vec3f(0.006, 0.02, 0.07), vec3f(0.025, 0.09, 0.27), pow(up, 1.5));
  var col = mix(day, late, uniforms.tank.x);
  let grey = dot(col, vec3f(0.33));
  return col + uniforms.one.rgb * grey * 0.18 * (0.5 + uniforms.now.w);
}
fn ground(x: f32) -> f32 {
  return -0.315 + 0.022 * sin(x * 3.1 + 0.8) + 0.012 * sin(x * 7.7 + 2.0);
}

fn sand(p: vec2f, base: vec3f, px: f32) -> vec3f {
  let line = ground(p.x);
  let depth = max(line - p.y, 0.0);
  let near = 1.0 / (0.16 + depth * 2.6);
  let g = vec2f(p.x * near, near * 1.7);
  let ripple = sin(g.y * 6.0 + 3.6 * noise(g * 1.3) + g.x * 0.8);
  let grain = noise(p * vec2f(420.0, 520.0)) - 0.5;
  var col = mix(vec3f(0.98, 0.82, 0.58), vec3f(0.72, 0.58, 0.44), cloud(g * 2.3));
  col *= 0.6 + 0.045 * ripple + 0.2 * grain;
  // Pebbles.
  let c = p * vec2f(34.0, 52.0);
  let cell = vec2i(floor(c));
  let h = rand(cell.x, cell.y);
  if (h > 0.8) {
    let e = (fract(c) - vec2f(0.5)) * vec2f(1.0, 1.5);
    let stone = cover(length(e) - 0.16 - 0.2 * rand(cell.y, cell.x), 0.08);
    col = mix(col, vec3f(0.35, 0.33, 0.31) * (0.5 + h * 0.6 + e.y * 0.9), stone * 0.8);
  }
  let light = net(g * vec2f(1.5, 1.1));
  col = col * lamp() * (0.5 + 1.15 * light * (0.7 + 0.5 * uniforms.sound.x)) + uniforms.two.rgb * light * 0.06;
  return mix(col, base, exp(-depth * 15.0) * 0.7);
}

// A long leaf from the ground, which the water moves.
fn blade(p: vec2f, root: vec2f, tall: f32, wide: f32, lean: f32, seed: f32, soft: f32) -> vec2f {
  let u = (p.y - root.y) / tall;
  if (u < -0.02 || u > 1.0) {
    return vec2f(0.0);
  }
  let t = uniforms.now.x;
  let sway = (0.05 + 0.03 * uniforms.sound.x) * sin(t * 0.7 - u * 2.6 + seed * 6.3) + 0.016 * sin(t * 1.9 - u * 6.0 + seed * 13.0);
  let x = p.x - root.x - (lean * u + sway) * u * tall * 2.2;
  let w = wide * (0.65 + 0.6 * u) * sqrt(max(1.0 - u * u, 0.0));
  return vec2f(cover(abs(x) - w, soft), x / max(w, 0.0005));
}

fn grass(col: vec3f, p: vec2f, at: f32, spread: f32, tall: f32, count: i32, key: i32, haze: f32, soft: f32, base: vec3f) -> vec3f {
  if (abs(p.x - at) > spread + tall * 0.6) {
    return col;
  }
  var out = col;
  for (var i = 0; i < count; i++) {
    let h = rand(i, key);
    let k = rand(i, key + 7);
    let x = at + (h - 0.5) * 2.0 * spread;
    let b = blade(p, vec2f(x, ground(x) - 0.02 * k), tall * (0.45 + 0.55 * k), 0.0085 + 0.004 * h, (h - 0.5) * 0.35, h * 3.0 + k, soft);
    if (b.x > 0.0) {
      let up = clamp((p.y - ground(x)) / tall, 0.0, 1.0);
      let vein = 1.0 - 0.35 * exp(-b.y * b.y * 24.0);
      var leaf = mix(vec3f(0.05, 0.24, 0.1), vec3f(0.36, 0.7, 0.2), up * 0.75 + 0.25 * k) * vein * (0.75 + 0.35 * b.y);
      leaf *= lamp() * (0.55 + 0.65 * up + 0.7 * net(p * 5.0) * up);
      out = mix(out, mix(leaf, base, haze), b.x);
    }
  }
  return out;
}

// A stem with round leaves on both sides, red like a stem plant under a strong lamp.
fn bush(col: vec3f, p: vec2f, at: f32, tall: f32, key: i32, haze: f32, soft: f32, base: vec3f) -> vec3f {
  var out = col;
  if (abs(p.x - at) > 0.2) {
    return out;
  }
  let t = uniforms.now.x;
  for (var i = 0; i < 5; i++) {
    let h = rand(i, key);
    let x0 = at + (f32(i) - 2.0) * 0.032;
    let high = tall * (0.65 + 0.35 * h);
    let u = (p.y - ground(x0)) / high;
    if (u < 0.0 || u > 1.02) {
      continue;
    }
    let mid = x0 + (0.02 * sin(t * 0.8 - u * 2.0 + h * 9.0) + (h - 0.5) * 0.06) * u;
    let d = p.x - mid;
    let side = select(-1.0, 1.0, d > 0.0);
    // Two rows that lie over each other, so that it is a bush and no comb.
    var leaf = 0.0;
    var vein = 0.0;
    for (var k = 0; k < 2; k++) {
      let up = u * 9.0 + 0.5 * f32(k) + 0.25 * side + h * 3.0;
      let one = rand(i32(floor(up)) * 3 + i32(side) + k * 17, i + key);
      let long = 0.043 * (1.0 - 0.5 * u) * (0.65 + 0.55 * one);
      let a = abs(d) / long;
      let v = (fract(up) - 0.42) * high / 9.0 / long - (0.35 + 0.35 * one) * a + 0.42 * a * a;
      let shape = cover((abs(v) - 0.3 * sqrt(max(a * (1.04 - a), 0.0))) * long, soft) * step(a, 1.04);
      if (shape > leaf) {
        vein = exp(-v * v * 300.0) - 0.35 * f32(k) + 0.4 * one - 0.2;
      }
      leaf = max(leaf, shape);
    }
    let stem = cover(abs(d) - 0.0016, soft);
    var c = mix(vec3f(0.22, 0.09, 0.07), mix(vec3f(0.85, 0.25, 0.24), uniforms.three.rgb, 0.35), u * 0.8);
    c *= lamp() * (0.42 + 0.7 * u) * (0.85 + 0.35 * vein) * (0.85 + 0.6 * net(p * 5.0));
    out = mix(out, mix(c, base, haze), max(leaf, stem));
  }
  return out;
}

struct Stone { d: f32, turn: f32 };
fn tower(p: vec2f, x: f32, half: f32, top: f32, key: f32) -> Stone {
  let q = p.x - x;
  var it: Stone;
  it.turn = q / half;
  let tooth = step(0.5, fract(q / half * 1.5 + 0.25)) * 0.022;
  let broken = 0.02 * noise(vec2f(q * 60.0, key));
  let rim = select(half, half * 1.16, p.y > top - 0.035);
  it.d = max(abs(q) - rim, p.y - top - tooth + broken);
  return it;
}

// The small ruin: two towers and a wall with a gate, where the shy one lives.
fn ruin(col: vec3f, p0: vec2f, at: f32, soft: f32, base: vec3f) -> vec3f {
  let p = vec2f(p0.x - at, p0.y - ground(at) + 0.028);
  if (abs(p.x) > 0.24 || p.y > 0.42 || p.y < -0.02) {
    return col;
  }
  let a = tower(p, -0.115, 0.052, 0.3, 3.0);
  let b = tower(p, 0.12, 0.042, 0.19, 8.0);
  let edge = 0.135 - 0.035 * smoothstep(0.0, 0.08, p.x) + 0.012 * noise(vec2f(p.x * 70.0, 1.0)) + 0.016 * step(0.5, fract(p.x * 19.0));
  let wall = max(abs(p.x) - 0.11, p.y - edge);
  var d = wall;
  var turn = 0.0;
  if (a.d < d) { d = a.d; turn = a.turn; }
  if (b.d < d) { d = b.d; turn = b.turn; }
  let body = cover(d, soft) * step(0.0, p.y + 0.02);
  if (body <= 0.0) {
    return col;
  }
  // Rows of stones.
  let row = floor(p.y / 0.0165);
  let along = (select(p.x, asin(clamp(turn, -1.0, 1.0)) * 0.05, turn != 0.0)) / 0.031 + 0.5 * (row - 2.0 * floor(row * 0.5));
  let f = vec2f(fract(along), fract(p.y / 0.0165));
  let joint = smoothstep(0.0, 0.1, f.x) * smoothstep(1.0, 0.9, f.x) * smoothstep(0.0, 0.16, f.y) * smoothstep(1.0, 0.84, f.y);
  let each = rand(i32(floor(along)) + 50, i32(row));
  var c = mix(vec3f(0.33, 0.34, 0.33), vec3f(0.52, 0.47, 0.4), each) * (0.5 + 0.5 * joint) * (0.7 + 0.5 * cloud(p * 60.0));
  let moss = smoothstep(0.5, 0.72, cloud(p * 17.0 + 4.0)) * 0.75;
  c = mix(c, vec3f(0.12, 0.3, 0.12) * (0.6 + 0.8 * noise(p * 150.0)), moss);
  let round = 1.0 - 0.72 * turn * turn;
  c *= lamp() * (0.34 + 0.4 * round + 1.0 * p.y) * (0.75 + 0.95 * net(p0 * 4.6));
  // Openings, with a light inside that knows the bass.
  let g = p - vec2f(0.012, 0.0);
  let gate = min(max(abs(g.x) - 0.036, g.y - 0.052), length(g - vec2f(0.0, 0.052)) - 0.036);
  let w1 = p - vec2f(-0.115, 0.205);
  let w2 = p - vec2f(0.12, 0.115);
  let window = min(min(max(abs(w1.x) - 0.0105, abs(w1.y) - 0.015), length(w1 - vec2f(0.0, 0.015)) - 0.0105),
    min(max(abs(w2.x) - 0.009, abs(w2.y) - 0.012), length(w2 - vec2f(0.0, 0.012)) - 0.009));
  let hole = min(gate, window);
  c *= 1.0 - 0.45 * cover(hole - 0.006, 0.005);
  let warm = mix(vec3f(1.0, 0.62, 0.25), uniforms.three.rgb, 0.45);
  let glow = (0.3 + 0.6 * uniforms.sound.x) * (0.55 + 0.6 * uniforms.tank.x);
  let inside = select(warm * glow * 0.45 * exp(-g.y * 15.0), warm * glow * 1.6, window < gate) + base * 0.12;
  c = mix(c, inside, cover(hole, soft));
  c += warm * glow * 0.2 * exp(-max(window, 0.0) * 50.0);
  return mix(col, mix(c, base, 0.2), body);
}

// A small eel with a dotted skin. It looks out of the gate when it is quiet.
fn shy(col: vec3f, p0: vec2f, at: f32, soft: f32) -> vec3f {
  let much = uniforms.tank.y;
  if (much < 0.01) {
    return col;
  }
  let t = uniforms.now.x;
  let from_x = at + 0.012;
  let long = 0.02 + 0.24 * much;
  let x = p0.x - from_x + 0.015;
  if (x < -0.02 || x > long + 0.03) {
    return col;
  }
  let floor_y = ground(at) + 0.012;
  let u = clamp(x / long, 0.0, 1.0);
  let mid = floor_y + 0.012 * sin(x * 42.0 - t * 1.3) * u + (0.055 + 0.018 * sin(t * 0.5)) * u * u * much;
  let head = clamp((x - long + 0.045) / 0.045, 0.0, 1.0);
  let w = 0.0155 * sqrt(max(1.0 - head * head * head, 0.0)) * (1.0 + 0.16 * smoothstep(0.0, 0.5, head));
  let y = p0.y - mid;
  // The fin along the back.
  let fin = cover(max(-y, y - w - 0.008 * (0.7 + 0.3 * sin(x * 260.0 - t * 3.0)) * (1.0 - head)), soft) * step(0.0, x) * step(x, long);
  let dark = smoothstep(-0.02, 0.055, x);
  let body = cover(abs(y) - w, soft) * smoothstep(-0.018, -0.006, x) * step(x, long);
  let hue = mix(uniforms.three.rgb, vec3f(1.0, 0.72, 0.2), 0.55);
  var skin = mix(hue * 0.95, vec3f(0.9, 0.86, 0.7), smoothstep(0.3, -0.9, y / max(w, 0.001)) * 0.7);
  let dots = smoothstep(0.55, 0.75, noise(vec2f(x * 210.0, y * 230.0)));
  skin = mix(skin, vec3f(0.06, 0.05, 0.1), dots * 0.7) * (0.6 + 0.4 * lamp());
  skin += hue * 0.25 * (0.3 + uniforms.tank.x);
  let e = vec2f(x - long + 0.018, y - 0.0045);
  skin = mix(skin, vec3f(1.0, 0.95, 0.7), cover(length(e) - 0.0042, soft));
  skin = mix(skin, vec3f(0.01), cover(length(e - vec2f(0.0008, 0.0)) - 0.0024, soft));
  let mouth = cover(abs(y + 0.0045 + (x - long) * 0.12) - 0.0008, soft) * smoothstep(long - 0.022, long - 0.012, x);
  skin = mix(skin, vec3f(0.05, 0.02, 0.04), mouth * 0.8);
  return mix(mix(col, (hue * 0.5 + 0.03) * dark, fin * 0.75 * dark), skin * (0.1 + 0.9 * dark), body);
}

struct Paint { col: vec3f, much: f32, light: vec3f };

// One fish, seen from the side. x is forward and 1 is the half of its body.
fn paint(q: vec2f, kind: i32, phase: f32, glow: f32, hue: f32, soft: f32) -> Paint {
  var it: Paint;
  it.col = vec3f(0.0);
  it.much = 0.0;
  it.light = vec3f(0.0);
  let mine = mix(uniforms.one.rgb, uniforms.two.rgb, hue);
  let also = mix(uniforms.two.rgb, uniforms.three.rgb, hue);
  let night = uniforms.tank.x;
  let shine = lamp();
  let beat = cos(phase);
  let x = q.x;
  let y = q.y;
  if (kind == 0) {
    // Neon: slender, with a stripe that shines.
    let s = clamp((x + 0.82) / 1.8, 0.0, 1.0);
    let h = 0.31 * pow(s, 0.55) * pow(max(1.0 - s, 0.0), 0.45) * 1.75 + 0.03;
    let body = cover(max(abs(y) - h, abs(x - 0.09) - 0.9), soft);
    let l = (x + 0.78) / (0.6 + 0.2 * beat);
    let fork = cover(max(abs(abs(y) + l * 0.33 - 0.02) - 0.13 * max(1.0 + l, 0.0) - 0.05 * -l, max(l, -l - 1.0)), soft);
    let back = cover(max(y - h - 0.24 * (1.0 - abs(x + 0.02) * 4.0), abs(x + 0.02) - 0.24), soft) * step(0.0, y);
    let low = cover(max(-y - h - 0.2 * (1.0 - abs(x + 0.32) * 3.4), abs(x + 0.32) - 0.28), soft) * step(y, 0.0);
    let clear = max(fork, max(back, low));
    let dark = mix(vec3f(0.1, 0.13, 0.17), vec3f(0.8, 0.84, 0.86), smoothstep(0.1, -0.24, y));
    let round = 0.55 + 0.55 * clamp(y / h * 0.5 + 0.5, 0.0, 1.0);
    let stripe = exp(-pow((y - 0.07 - 0.03 * x) / 0.075, 2.0)) * smoothstep(-0.62, -0.3, x);
    let red = smoothstep(0.02, -0.06, y) * smoothstep(0.32, -0.02, x) * smoothstep(-0.95, -0.6, x);
    let neon = mix(vec3f(0.1, 0.85, 1.0), mine, 0.62);
    let fire = mix(vec3f(1.0, 0.16, 0.2), also, 0.5);
    it.col = dark * round * shine * 0.75;
    it.col = mix(it.col, fire * (0.45 + 0.4 * round), red * 0.85);
    it.col = mix(it.col, neon, stripe * 0.9);
    it.col += neon * stripe * (0.35 + 1.1 * glow) + fire * red * (0.12 + 0.55 * glow);
    let e = length(q - vec2f(0.7, 0.05));
    it.col = mix(it.col, vec3f(0.85, 0.95, 1.0), cover(e - 0.115, soft));
    it.col = mix(it.col, vec3f(0.01), cover(e - 0.07, soft));
    it.much = max(body, clear * 0.42);
    it.col = mix(mix(neon, fire, 0.45) * 0.3 + shine * 0.12, it.col, body);
    let r = vec2f(max(abs(x) - 0.45, 0.0), y - 0.05);
    it.light = neon * exp(-dot(r, r) * 5.0) * (0.03 + 0.09 * night + 0.32 * glow);
  } else if (kind == 1) {
    // Angelfish: a high disc with long fins and dark bands.
    let ay = abs(y);
    let r = length(vec2f(x / 0.8, y / 0.66));
    let nose = ay * 1.2 - 0.66 * (1.02 - x);
    let d = max(min((r - 1.0) * 0.62, 1.0), nose * 0.8);
    let body = cover(d, soft);
    let bend = 0.07 * sin(phase * 0.5 - ay * 2.2) * ay;
    // The sails begin broad on the back and end in a long point behind.
    let reach = select(1.62, 1.75, y < 0.0);
    let v = clamp(ay / reach, 0.0, 1.0);
    let front = 0.42 - 1.35 * v * v + bend;
    let rear = -0.52 - 0.72 * v * v * v - 0.22 * v + 0.3 * sin(v * 3.1416) + bend;
    let sail = cover(max(max(x - front, rear - x), max(ay - reach, 0.3 - ay)) * 0.8, soft);
    let l = (x + 0.62) / (0.56 + 0.1 * beat);
    let tail = cover(max(abs(y) - 0.13 + l * 0.27, max(l, -l - 1.0)), soft);
    let th = -y - 0.45;
    let thread = cover(abs(x - 0.27 + 0.3 * th * th + 0.04 * sin(phase * 0.4 + th * 3.0)) - 0.022 * max(1.0 - th / 1.3, 0.0), soft) * step(0.0, th) * step(th, 1.3);
    let fin = max(sail, max(tail, thread));
    let lane = x + 0.28 * ay * ay - bend;
    let band = max(max(exp(-pow((lane - 0.52) / 0.05, 2.0)), exp(-pow((lane - 0.06) / 0.075, 2.0))), exp(-pow((lane + 0.42) / 0.07, 2.0)));
    let round = 0.62 + 0.5 * (1.0 - r * r) + 0.25 * y;
    let scale = 0.94 + 0.06 * sin(x * 50.0 + y * 50.0) * sin(x * 50.0 - y * 50.0);
    let pearl = mix(vec3f(0.86, 0.88, 0.84), mine, 0.4);
    it.col = pearl * round * scale * shine * 0.8 + also * exp(-pow(y - 0.32, 2.0) * 14.0) * 0.22;
    let rays = 0.72 + 0.28 * sin((x + 0.9 * v * v) * 46.0 / (1.2 - v));
    let film = mix(pearl, mine, 0.6) * (0.4 + 0.25 * rays) * shine + mine * (0.16 + 0.5 * glow) * rays;
    it.col = mix(mix(film, it.col, body), vec3f(0.03, 0.035, 0.07), band * mix(0.5, 0.88, body));
    let edge = exp(-pow(d / 0.045, 2.0));
    it.col += mine * edge * body * (0.12 + 0.6 * glow);
    let e = length(q - vec2f(0.6, 0.07));
    it.col = mix(it.col, mix(vec3f(1.0, 0.5, 0.2), also, 0.4), cover(e - 0.095, soft) * body);
    it.col = mix(it.col, vec3f(0.01), cover(e - 0.055, soft) * body);
    it.much = max(body, fin * (0.8 - 0.25 * v));
    it.light = mine * exp(-dot(q, q) * 1.6) * (0.02 + 0.07 * night + 0.2 * glow);
  } else if (kind == 2) {
    // A fighter with veils: the fins are its coat, and they flow behind.
    let s = clamp((x + 0.75) / 1.72, 0.0, 1.0);
    let h = 0.27 * pow(s, 0.6) * pow(max(1.0 - s, 0.0), 0.42) * 1.95 + 0.02;
    let body = cover(max(abs(y - 0.02 * x) - h, abs(x - 0.1) - 0.86), soft) * smoothstep(-0.8, -0.35, x);
    let c = q - vec2f(-0.42, 0.0);
    let far = length(c);
    let angle = atan2(c.y, -c.x);
    let flow = 0.2 * sin(phase * 0.45 - far * 3.0 + angle * 1.5) + 0.07 * sin(phase * 0.8 - far * 6.0 + angle * 4.0);
    let a = angle + flow * far;
    let hem = 1.42 + 0.1 * sin(a * 13.0 + phase * 0.3) + 0.06 * sin(a * 29.0) - 0.28 * abs(a);
    let veil = cover((far - hem) * 0.7, soft * 1.5) * cover(abs(a) - 1.25, 0.05) * step(c.x, 0.1);
    let top = y - 0.12;
    let sail = cover(max(abs(x + 0.18 + 0.55 * top + flow * top) - 0.52 * (1.0 - 0.5 * top) - 0.02 * sin(top * 30.0), max(-top, top - 0.8 - 0.06 * sin(x * 24.0))), soft);
    let dn = -y - 0.1;
    let skirt = cover(max(abs(x + 0.2 + 0.4 * dn - flow * dn) - 0.62 * (1.0 - 0.35 * dn), max(-dn, dn - 0.72 - 0.07 * sin(x * 21.0 + 1.0))), soft);
    let fin = max(veil, max(sail, skirt));
    let rays = 0.55 + 0.45 * pow(abs(cos(a * 21.0)), 0.6);
    let depth = clamp(far / 1.45, 0.0, 1.0);
    var film = mix(mine, also, depth * 0.9) * (0.35 + 0.4 * rays) * (0.5 + 0.5 * dot(shine, vec3f(0.33)));
    film += mix(mine, also, depth) * (0.12 + 0.6 * glow) * (0.4 + 0.6 * rays) + vec3f(0.9, 0.95, 1.0) * smoothstep(0.86, 1.0, far / max(hem, 0.1)) * 0.18 * veil;
    let round = 0.45 + 0.65 * clamp(y / h * 0.5 + 0.5, 0.0, 1.0);
    let scale = 0.8 + 0.3 * sin(x * 52.0 + y * 20.0) * sin(y * 58.0);
    let skin = mix(mine, vec3f(0.12, 0.14, 0.3), 0.45) * round * scale * (0.35 + 0.75 * shine) + mine * (0.1 + 0.3 * glow);
    it.col = mix(film, skin, body);
    let e = length(q - vec2f(0.7, 0.05));
    it.col = mix(it.col, vec3f(0.9, 0.95, 1.0), cover(e - 0.07, soft));
    it.col = mix(it.col, vec3f(0.01), cover(e - 0.045, soft));
    it.much = max(body, fin * (0.62 + 0.2 * rays));
    it.light = mix(mine, also, 0.4) * exp(-dot(c, c) * 1.1) * (0.02 + 0.08 * night + 0.22 * glow);
  } else {
    // One of the ground: a stout one with feelers and an armor of plates.
    let s = clamp((x + 0.8) / 1.72, 0.0, 1.0);
    let h = 0.42 * pow(s, 0.8) * pow(max(1.0 - s, 0.0), 0.36) * 1.65 + 0.03;
    let body = cover(max(max(y - h, -y - h * 0.5), abs(x - 0.06) - 0.88), soft);
    let l = (x + 0.74) / (0.44 + 0.1 * beat);
    let tail = cover(max(abs(abs(y - 0.03) + l * 0.24 - 0.02) - 0.13 * max(1.0 + l, 0.0) - 0.03, max(l, -l - 1.0)), soft);
    let back = cover(max(y - h - 0.36 * (1.0 - abs(x - 0.08 + (y - h) * 0.6) * 4.2), abs(x - 0.08 + (y - h) * 0.6) - 0.24), soft) * step(0.0, y);
    let feel = cover(abs(x - 0.84 - 0.12 * (-y - 0.12) - 0.03 * sin(phase * 0.7)) - 0.014, soft) * step(-0.42, y) * step(y, -0.1);
    let plates = 0.75 + 0.25 * smoothstep(0.0, 0.18, fract(x * 6.5 + abs(y - 0.05) * 2.0));
    let spots = smoothstep(0.5, 0.7, noise(q * 11.0 + 3.0));
    let bronze = mix(vec3f(0.72, 0.52, 0.32), mix(uniforms.three.rgb, vec3f(0.8), 0.3), 0.45);
    it.col = bronze * (0.35 + 0.7 * clamp(y / 0.4 + 0.4, 0.0, 1.0)) * plates * shine * 1.15;
    it.col = mix(it.col, vec3f(0.07, 0.07, 0.09), spots * 0.55 * step(-0.05, y));
    let line = exp(-pow((y - 0.06) / 0.05, 2.0)) * smoothstep(-0.8, -0.2, x) * smoothstep(0.7, 0.3, x);
    it.col += also * line * (0.15 + 0.6 * glow);
    let e = length(q - vec2f(0.6, 0.14));
    it.col = mix(it.col, vec3f(0.95, 0.85, 0.5), cover(e - 0.075, soft));
    it.col = mix(it.col, vec3f(0.01), cover(e - 0.048, soft));
    it.much = max(body, max(max(tail, back) * 0.65, feel));
    it.col = mix(bronze * 0.4 * shine + also * 0.12, it.col, body);
  }
  return it;
}

fn swim(col0: vec3f, p: vec2f, wide: f32, first: i32, last: i32, px: f32, base: vec3f) -> vec3f {
  var col = col0;
  for (var i = first; i < last; i++) {
    let a = uniforms.fish[i * 3];
    let b = uniforms.fish[i * 3 + 1];
    let c = uniforms.fish[i * 3 + 2];
    let size = a.z;
    if (size <= 0.0) {
      continue;
    }
    let d = p - vec2f(a.x * wide, a.y);
    if (abs(d.x) > size * 2.4 || abs(d.y) > size * 2.2) {
      continue;
    }
    // While it turns one sees it shorter, and from the front never as a line.
    let face = select(-1.0, 1.0, a.w >= 0.0) * max(abs(a.w), 0.2);
    let kind = i32(floor(b.w));
    let far = fract(b.w);
    let lean = b.x;
    let co = cos(lean);
    let si = sin(lean);
    var q = vec2f(d.x / face, d.y);
    q = vec2f(q.x * co + q.y * si, -q.x * si + q.y * co) / size;
    // A wave runs from the head to the tail and grows on its way. One sees it as a
    // bend, and as a body that gets shorter where it swings toward the eye.
    let back = clamp((0.75 - q.x) / 1.9, 0.0, 1.35);
    let grow = back * back;
    let run = b.y - back * 3.6;
    q.y -= c.x * grow * sin(run) + c.y * grow * 0.8;
    q.x -= (c.x * 1.3 + abs(c.y) * 0.4) * grow * (0.5 + 0.5 * cos(run)) * -0.9;
    let it = paint(q, kind, b.y, fract(b.z * 0.5) * 2.0, floor(b.z * 0.5) / 100.0, px / size * 0.9 + 0.008);
    let lit = 0.82 + 0.75 * net(p * 5.0) * (1.0 - 0.6 * uniforms.tank.x) + 0.3 * p.y;
    col = mix(col, mix(it.col * lit, base, far * 0.75), it.much);
    col += it.light * (1.0 - far * 0.6) * (1.0 - it.much);
  }
  return col;
}

fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  let t = uniforms.now.x;
  let wide = aspect / 1.6;
  let base = water(p);
  var col = base;
  // Light from the lamp in slanted sheets.
  let slant = p.x + (0.5 - p.y) * 0.22;
  let sheet = noise(vec2f(slant * 7.0 + t * 0.06, t * 0.09)) * 0.65 + noise(vec2f(slant * 19.0 - t * 0.08, t * 0.12 + 4.0)) * 0.35;
  let beam = smoothstep(0.45, 0.85, sheet) * exp(-(0.5 - p.y) * 2.1) * (0.7 + 0.5 * uniforms.sound.x);
  col += lamp() * vec3f(0.12, 0.26, 0.3) * beam;

  // The back of the tank: rocks and plants that are lost in the water.
  let hill = ground(p.x) + 0.05 + 0.17 * smoothstep(0.1, 0.62, p.x / wide) * (0.7 + 0.5 * noise(vec2f(p.x * 6.0, 2.0))) + 0.09 * cloud(vec2f(p.x * 5.0, 9.0));
  let rock = mix(vec3f(0.1, 0.13, 0.15), vec3f(0.24, 0.25, 0.24), cloud(p * vec2f(16.0, 24.0))) * lamp() * (0.6 + 0.8 * net(p * 4.0));
  col = mix(col, mix(rock, base, 0.62), cover(p.y - hill, px + 0.003));
  col = grass(col, p, -0.68 * wide, 0.12, 0.62, 9, 11, 0.62, px + 0.0015, base);
  col = grass(col, p, 0.08 * wide, 0.13, 0.4, 8, 23, 0.68, px + 0.0015, base);
  col = swim(col, p, wide, 0, 8, px, base);
  if (p.y < ground(p.x) + 0.01) {
    col = mix(col, sand(p, base, px), cover(p.y - ground(p.x), px + 0.001));
  }
  let at = RUIN * wide;
  // Where the ruin stands it is darker.
  col *= 1.0 - 0.45 * exp(-pow((p.x - at) / 0.19, 2.0) * 1.6 - pow((p.y - ground(at) + 0.034) / 0.02, 2.0));
  col = ruin(col, p, at, px, base);
  col = shy(col, p, at, px);
  col = bush(col, p, 0.36 * wide, 0.3, 31, 0.12, px, base);
  col = grass(col, p, 0.56 * wide, 0.1, 0.56, 12, 47, 0.1, px, base);
  col = swim(col, p, wide, 8, 30, px, base);
  col = grass(col, p, -0.76 * wide, 0.075, 0.5, 8, 61, 0.0, px * 1.5 + 0.001, base);
  col = bush(col, p, 0.75 * wide, 0.2, 71, 0.0, px * 1.5 + 0.001, base);

  // Bubbles: a clear ball with a bright rim and two lights.
  for (var i = 0; i < 28; i++) {
    let b = uniforms.bubbles[i];
    let d = (p - vec2f(b.x * wide, b.y)) / max(b.z, 0.0001);
    let r = length(d * vec2f(1.0 + b.w, 1.0 - b.w));
    if (b.z <= 0.0 || r > 1.3) {
      continue;
    }
    let soft = px / b.z;
    let in_it = cover(r - 1.0, soft);
    let rim = pow(clamp(r, 0.0, 1.0), 5.0);
    let spot = exp(-dot(d - vec2f(-0.35, 0.42), d - vec2f(-0.35, 0.42)) * 22.0) + 0.4 * exp(-dot(d - vec2f(0.35, -0.45), d - vec2f(0.35, -0.45)) * 14.0);
    col += in_it * (lamp() * (rim * 0.34 + spot * 0.95) + uniforms.two.rgb * rim * 0.14);
  }
  // The surface from below, and the darker corners of the glass.
  let top = 0.5 - p.y;
  let wave = 0.014 + 0.006 * sin(p.x * 9.0 + t * 0.8) + 0.004 * sin(p.x * 23.0 - t * 1.3);
  col += lamp() * vec3f(0.45, 0.75, 0.8) * (exp(-pow((top - wave) / 0.004, 2.0)) * 0.5 + exp(-top * 26.0) * 0.32);
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.7;
  col = 1.0 - exp(-col * 1.62);
  // Clear water keeps colors strong.
  col = max(mix(vec3f(dot(col, vec3f(0.3, 0.59, 0.11))), col, 1.32), vec3f(0.0));
  col += (rand(i32(uv.x * nsh.size.x * nsh.scale), i32(uv.y * nsh.size.y * nsh.scale)) - 0.5) / 255.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
