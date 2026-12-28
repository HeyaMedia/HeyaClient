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
  let bad = step(0.5, uniforms.place.z);
  let cell = floor(p * 46.0);
  let h = rand(i32(cell.x), i32(cell.y) + 900);
  let at = (cell + 0.2 + 0.6 * vec2f(rand(i32(cell.x), i32(cell.y)), h)) / 46.0;
  let star = step(0.72, h) * exp(-distance(p, at) / (px * 0.7)) * (0.35 + 0.3 * sin(uniforms.now.x * (1.0 + h * 2.0) + h * 40.0));
  col += vec3f(0.7, 0.78, 1.0) * star * smoothstep(0.15, 0.6, up) * (1.0 - bad);
  // The moon stands aside, and not in every sky.
  if (uniforms.place.w > 0.0) {
    let m = p - vec2f(-0.34 * aspect, 0.56);
    let disc = cover(length(m) - 0.026, px);
    col += vec3f(0.95, 0.9, 0.78) * (disc * (0.75 + 0.25 * noise(m * 90.0)) + 0.13 * exp(-length(m) * 11.0));
  }
  var fire = vec3f(0.0);
  for (var i = 0; i < 12; i++) {
    fire += shell(i, p, aspect, px);
  }
  // What burned before hangs as smoke, and what burns now lights it.
  let drift = vec2f(uniforms.now.x * 0.018, uniforms.now.x * -0.006);
  let haze = clouds(p * vec2f(2.3, 3.6) + drift);
  let body = smoothstep(0.38, 0.85, haze) * (0.12 + uniforms.sound.z) * smoothstep(0.02, 0.3, up);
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
  let depth = 27.0;
  let q = vec2f(p.x * depth / FOCAL + uniforms.other.w * 0.6, p.y * depth / FOCAL + EYE);
  let blur = px * depth / FOCAL;
  var d = 100.0;
  var paint = vec3f(0.62, 0.085, 0.035);
  if (uniforms.place.x < 0.5) {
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
      let wall = box(vec2f(q.x, y + 0.75), vec2f(half * 0.55, 0.8));
      if (wall < 0.0 && slope > 0.0) {
        paint = vec3f(0.95, 0.42, 0.13) * (0.45 + 0.55 * step(0.28, fract(q.x * 1.6)));
      }
      d = min(d, min(slope, wall));
    }
    d = min(d, box(vec2f(q.x, q.y - 10.6), vec2f(0.07, 1.5)));
  }
  let lit = 0.95 * exp(-q.y * 0.17) + 0.12;
  return mix(col, paint * (lit * (0.8 + 0.25 * uniforms.sound.x) + flash * 0.9) + vec3f(0.02, 0.012, 0.02), cover(d, blur));
}

// A flag for shaved ice, and signs with strokes that only look like words.
fn writing(q: vec2f, id: i32, ice: bool) -> f32 {
  if (ice) {
    var d = line(q, vec2f(0.0, 0.8), vec2f(0.0, -0.75));
    d = min(d, line(q, vec2f(0.0, -0.75), vec2f(-0.16, -0.6)));
    d = min(d, line(q, vec2f(-0.75, 0.32), vec2f(-0.2, 0.32)));
    d = min(d, line(q, vec2f(-0.2, 0.32), vec2f(-0.78, -0.62)));
    d = min(d, line(q, vec2f(0.62, 0.5), vec2f(0.16, 0.18)));
    d = min(d, line(q, vec2f(0.12, 0.25), vec2f(0.8, -0.62)));
    return min(d, line(q, vec2f(-0.42, 0.78), vec2f(-0.24, 0.6))) - 0.075;
  }
  var d = 9.0;
  for (var i = 0; i < 5; i++) {
    let a = vec2f(own(id, i * 4 + 20), own(id, i * 4 + 21)) * 1.5 - 0.75;
    let level = own(id, i * 4 + 22);
    let to = select(vec2f(a.x, -a.y * 0.9 - 0.2), vec2f(-a.x * 0.9 + 0.1, a.y + 0.1), level < 0.6);
    d = min(d, line(q, a, to));
  }
  return d - 0.08;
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
  let wide = 2.7;
  let along = (z + uniforms.now.y * 0.37 + side * 0.9) / wide;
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
  let flash = uniforms.light.rgb;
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
    col = paint * (shade * lamp * vec3f(0.95, 0.66, 0.42) + flash * 0.6);
    let board = vec2f((u - 0.5) * wide, y - 2.38);
    let plate = cover(box(board, vec2f(select(0.68, 0.26, own(id, 5) < 0.3), 0.21)), 0.012 + stretch);
    col = mix(col, vec3f(1.0, 0.84, 0.6) * lamp * (0.6 + 0.4 * exp(-dot(board, board) * 3.0)), plate);
    let letter = floor(board.x / 0.36 + 0.5);
    let ice = own(id, 5) < 0.3;
    if (abs(letter) < select(1.6, 0.6, ice)) {
      let q = vec2f((board.x - letter * 0.36) * side, board.y) / select(0.15, 0.17, ice);
      let ink = cover(writing(q, id * 7 + i32(letter), ice), 0.08 + stretch * 5.0);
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
  let q = vec2f(x * 1.1, z * 0.9 + uniforms.now.y);
  let row = floor(q.y);
  let tile = vec2f(fract(q.x + 0.5 * (row - 2.0 * floor(row * 0.5))), fract(q.y));
  let gap = smoothstep(0.0, 0.05, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)));
  let stone = 0.55 + 0.35 * noise(q * 5.0) * detail + 0.1 * rand(i32(floor(q.x + 0.5 * row)), i32(row));
  let near = exp(-(WIDE - min(abs(x), WIDE)) * 0.95);
  let pool = 0.6 + 0.4 * sin((z + uniforms.now.y * 0.37) / 2.7 * TAU);
  let wet = select(0.16, 0.75, abs(uniforms.place.z - 1.0) < 0.5);
  var col = vec3f(0.15, 0.105, 0.09) * stone * mix(1.0, mix(0.55, 1.0, gap), detail);
  col *= WARM * (0.35 + 1.5 * near * (0.7 + 0.3 * pool)) * (0.85 + 0.25 * uniforms.sound.x) + vec3f(0.06, 0.07, 0.14) + uniforms.light.rgb * 1.7;
  let gleam = noise(vec2f(x * 7.0, z * 0.8 + uniforms.now.y)) * noise(vec2f(x * 1.7, z * 2.2));
  let streak = exp(-pow((x - uniforms.light.w * z * 0.28) * 0.5, 2.0));
  col += wet * gleam * (uniforms.light.rgb * (0.35 + 0.9 * streak) + WARM * near * 0.7);
  let mist = 1.0 - exp(-z * 0.045);
  return mix(col, vec3f(0.17, 0.078, 0.045) + uniforms.light.rgb * 0.1, mist * 0.8);
}

// Someone who walks past or stands and looks up, in meters from their feet.
fn someone(q: vec2f, id: i32, walk: f32, stands: bool) -> f32 {
  let kind = own(id, 41);
  let step_ = select(sin(walk), 0.0, stands);
  let lift = abs(cos(walk)) * 0.028 * select(1.0, 0.0, stands);
  let p = vec2f(q.x, q.y - lift);
  var d = 9.0;
  for (var i = 0; i < 2; i++) {
    let s = f32(i) * 2.0 - 1.0;
    let swing = select(sin(walk + f32(i) * 3.14159) * 0.35, 0.0, stands);
    let bend = select(max(0.0, cos(walk + f32(i) * 3.14159)) * 0.85, 0.0, stands);
    let hip = vec2f(select(0.0, s * 0.085, stands), 0.84);
    let knee = hip + vec2f(sin(swing), -cos(swing)) * 0.42;
    let foot = knee + vec2f(sin(swing - bend), -cos(swing - bend)) * 0.41;
    d = min(d, line(p, hip, knee) - 0.072);
    d = min(d, line(p, knee, foot) - 0.05);
    d = min(d, line(p, foot, foot + vec2f(select(0.1, s * 0.03, stands), -0.012)) - 0.034);
    let reach = select(-swing * 0.85, s * 0.1, stands);
    let shoulder = vec2f(select(0.0, s * 0.17, stands), 1.3);
    let elbow = shoulder + vec2f(sin(reach), -cos(reach)) * 0.27;
    var hand = elbow + vec2f(sin(reach + 0.45), -cos(reach + 0.45)) * 0.24;
    if (i == 1 && kind > 0.3 && kind < 0.55) {
      // A round fan, waved before the face.
      hand = vec2f(0.27, 1.27 + 0.03 * sin(uniforms.now.x * 6.0 + f32(id)));
      d = min(d, length(p - hand - vec2f(0.03, 0.14)) - 0.105);
    }
    d = min(d, line(p, shoulder, elbow) - 0.05);
    d = min(d, line(p, elbow, hand) - 0.042);
  }
  let trunk = line(p, vec2f(0.0, 0.92), vec2f(0.015, 1.27)) - select(0.135, 0.175, stands);
  d = soft(d, trunk, 0.06);
  if (kind < 0.62) {
    // A yukata falls straight and follows the step.
    let v = clamp((p.y - 0.2) / 0.85, 0.0, 1.0);
    let half = mix(0.2 + abs(step_) * 0.11, 0.155, v);
    let skirt = max(abs(p.x - step_ * 0.03 * (1.0 - v)) - half, max(0.2 - p.y, p.y - 1.05));
    d = soft(d, skirt, 0.05);
    let sleeve = box(p - vec2f(select(-step_ * 0.12, 0.2, stands), 1.02), vec2f(0.075, 0.17)) - 0.02;
    d = min(d, sleeve);
  }
  let head = vec2f(0.03, 1.55);
  d = min(d, line(p, vec2f(0.01, 1.36), head) - 0.052);
  d = min(d, length((p - head) * vec2f(1.08, 0.92)) - 0.105);
  if (kind < 0.3) {
    d = min(d, length(p - head - vec2f(-0.075, 0.095)) - 0.062);
  }
  if (kind > 0.82 && id > 2 && id < 11) {
    // A child on the shoulders, with a balloon now and then.
    let c = p - vec2f(-0.05, 1.47);
    d = soft(d, line(c, vec2f(0.0, 0.06), vec2f(0.03, 0.27)) - 0.085, 0.05);
    d = soft(d, length((c - vec2f(0.05, 0.44)) * vec2f(1.05, 0.95)) - 0.088, 0.03);
    d = min(d, line(c, vec2f(0.05, 0.0), vec2f(0.17, -0.17)) - 0.036);
    d = min(d, line(c, vec2f(0.17, -0.17), vec2f(0.15, -0.36)) - 0.03);
    d = min(d, line(c, vec2f(0.05, 0.25), vec2f(0.2, 0.36 + 0.05 * sin(uniforms.now.x * 2.2))) - 0.027);
  }
  let rain = abs(uniforms.place.z - 1.0) < 0.5;
  if (select(kind > 0.62 && kind < 0.7, own(id, 45) < 0.62, rain)) {
    let c = p - vec2f(0.07, 1.74);
    let roof = max(length(c * vec2f(1.0, 1.7)) - 0.55, -c.y - 0.0);
    d = min(d, max(roof, -(length((c + vec2f(0.0, 0.05)) * vec2f(1.0, 1.75)) - 0.44)));
    d = min(d, line(p, vec2f(0.07, 1.1), vec2f(0.07, 2.1)) - 0.012);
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
  let flash = uniforms.light.rgb;

  let wall = stalls(p, eye, px);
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
  col = mix(col, wall.color, wall.solid);
  if (wall.solid > 0.5) {
    depth = wall.depth;
  }
  col += wall.glow;
  // The end of the street lies in the haze of all its lights.
  col += vec3f(0.23, 0.1, 0.045) * exp(-length(p * vec2f(1.3, 4.0)) * 5.0) * (0.8 + 0.35 * uniforms.sound.x);

  // Paper lanterns on strings across the street, from far to near.
  for (var k = 4; k >= 0; k--) {
    let z = 5.7 + f32(k) * 3.4;
    let q = vec2f(p.x * z / FOCAL + eye, p.y * z / FOCAL + EYE);
    if (abs(q.x) > WIDE + 0.2 || q.y < 2.3 || q.y > 4.6) {
      continue;
    }
    let grain = px * z / FOCAL;
    let sag = 3.75 + own(k, 80) * 0.35 - 0.55 * (1.0 - q.x * q.x / (WIDE * WIDE)) + 0.02 * sin(t * 0.8 + f32(k));
    let rope = cover(abs(q.y - sag) - 0.008, grain) * 0.8;
    col = mix(col, vec3f(0.02, 0.012, 0.015), rope);
    let every = 0.74;
    let n = floor(q.x / every + 0.5);
    let id = i32(n) + k * 37;
    let hang = 3.75 + own(k, 80) * 0.35 - 0.55 * (1.0 - n * n * every * every / (WIDE * WIDE));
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
    col += paper * exp(-max(shape, 0.0) * 11.0) * 0.17 * breathe * (1.0 - smoothstep(0.12, 0.36, abs(l.x))) * (1.0 - smoothstep(0.2, 0.5, abs(l.y)));
    col = mix(col, lit, cover(shape, grain * 1.2));
    let caps = box(vec2f(l.x, abs(l.y) - 0.185), vec2f(0.07, 0.02));
    col = mix(col, vec3f(0.03, 0.015, 0.015), cover(caps, grain));
  }

  // Steam from the stalls that cook.
  var steam = 0.0;
  let where_ = exp(-abs(abs(p.x) - 0.42) * 6.0) * smoothstep(-0.12, 0.08, p.y) * (1.0 - smoothstep(0.1, 0.42, p.y));
  if (where_ > 0.02) {
    steam = clouds(vec2f(p.x * 5.0 + sin(t * 0.3), p.y * 4.0 - t * 0.22)) * clouds(p * 9.0 - vec2f(t * 0.05, t * 0.4));
  }
  col += steam * where_ * (WARM * 0.5 + flash * 0.45);

  // The people, the far ones first. The nearest are out of focus.
  for (var i = 0; i < 15; i++) {
    let k = f32(i) / 14.0;
    let z = 15.0 * exp(-1.952 * k) + own(i, 30) * 0.25;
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
    let stands = own(i, 33) < 0.34 && i < 11;
    let half = min(WIDE + 0.5, aspect * 0.5 * scale + 0.9);
    let pace = (0.55 + 0.5 * own(i, 34)) * tall;
    let way = select(-1.0, 1.0, own(i, 35) < 0.5);
    var x = (own(i, 36) * 1.7 - 0.85) * min(WIDE, half * 0.8);
    if (!stands) {
      x = (fract(own(i, 36) + t * pace / (2.0 * half)) * 2.0 - 1.0) * half * way;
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
    // One step takes 0.68 m, so that the feet stay where they stand.
    let walk = t * pace / tall / 0.68 * 3.14159 + own(i, 38) * TAU;
    let d = someone(q, i, walk, stands);
    let shape = cover(d, blur);
    if (shape <= 0.0) {
      let under = length(vec2f(q.x * 1.6, (q.y + 0.01) * 7.0));
      col *= 1.0 - 0.45 * exp(-under * under * 5.0) * step(p.y, 0.0);
      continue;
    }
    let outer = clamp(abs(x) / WIDE, 0.0, 1.0);
    // Light catches the edge that faces it: the stalls beside, the sky above.
    var rim = smoothstep(-0.028 - blur, 0.004, d) * (1.0 - 9.0 * max(blur - 0.012, 0.0));
    var faces = vec2f(0.0, 1.0);
    if (rim > 0.01) {
      faces = clamp(vec2f((someone(q + vec2f(0.012, 0.0), i, walk, stands) - d) * way, someone(q + vec2f(0.0, 0.012), i, walk, stands) - d) / 0.012, vec2f(-1.0), vec2f(1.0));
    }
    let toward = clamp(faces.x * sign(x + 0.001) * 0.9 + 0.12, 0.0, 1.0);
    let robe = mix(vec3f(0.1, 0.11, 0.22), mix(uniforms.cloth.rgb, vec3f(0.5, 0.14, 0.12), own(i, 40)), own(i, 39)) * 0.11;
    let fold = 0.8 + 0.2 * sin(q.x * 60.0 + q.y * 14.0);
    var skin = robe * fold * (0.5 + 0.6 * outer) + vec3f(0.008, 0.006, 0.013);
    skin += WARM * rim * (toward * toward * (0.35 + 0.6 * outer) + 0.03) * (0.8 + 0.3 * uniforms.sound.x);
    let above = clamp(faces.y * 0.85 + faces.x * clamp(uniforms.light.w * 1.6 - x * 0.15, -0.6, 0.6) + 0.05, 0.0, 1.0);
    skin += flash * (rim * above * 0.85 + robe * 1.2 + 0.008);
    skin = mix(skin, vec3f(0.17, 0.078, 0.045), (1.0 - exp(-z * 0.045)) * 0.7);
    col = mix(col, skin, shape);
  }

  // Fireflies when little happens.
  let still = 1.0 - smoothstep(0.1, 0.4, uniforms.now.w);
  if (still > 0.0 && uniforms.place.z < 0.5) {
    for (var i = 0; i < 9; i++) {
      let h = own(i, 60);
      let at = vec2f((own(i, 61) - 0.5) * aspect + 0.07 * sin(t * (0.21 + h * 0.2) + h * 30.0),
        0.02 + 0.22 * own(i, 62) + 0.05 * sin(t * (0.31 + h * 0.17) + h * 60.0));
      let blink = pow(0.5 + 0.5 * sin(t * (0.8 + h) + h * 90.0), 3.0);
      col += vec3f(0.72, 1.0, 0.36) * still * blink * (exp(-distance(p, at) / (px * 2.6)) + 0.12 * exp(-distance(p, at) * 42.0));
    }
  }
  // Rain, or snow in the winter.
  if (uniforms.place.z > 0.5) {
    let snow = uniforms.place.z > 1.5;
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
      col += step(0.52, rand(i32(c.y) + 7, i32(c.x) + i)) * drop * (vec3f(0.34, 0.36, 0.44) + flash * 1.1 + WARM * 0.35 * smoothstep(0.35, 0.0, p.y));
    }
  }

  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.62;
  col = 1.0 - exp(-col * 1.5);
  col += (rand(i32(uv.x * nsh.size.x * nsh.scale), i32(uv.y * nsh.size.y * nsh.scale)) - 0.5) / 255.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
