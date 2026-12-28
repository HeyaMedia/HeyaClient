/**
 * The deep sea. Light falls from above and gives way to the dark as the eye
 * sinks. Jellyfish are clear bells with arms that trail behind their way, and
 * small lights in the water follow the melody. All shapes are formulas, so that
 * nothing has to be loaded.
 */
export const deepShader = /* wgsl */ `
struct Uniforms {
  jellies: array<vec4f, 84>,
  melody: array<vec4f, 8>,
  now: vec4f,
  sound: vec4f,
  place: vec4f,
  burst: vec4f,
  tint: vec4f,
  other: vec4f,
};

const TAU = 6.2831853;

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

// A narrow screen, such as a phone's, has the same animals closer together.
fn place(at: vec2f) -> vec2f {
  return vec2f(at.x * clamp(nsh.size.x / max(nsh.size.y, 1.0) / 1.6, 0.42, 1.35), at.y);
}

// The water itself: light from the surface, which the deep swallows, red first.
fn water(p: vec2f, aspect: f32) -> vec3f {
  let deep = uniforms.place.x;
  let up = clamp(p.y + 0.5, 0.0, 1.0);
  let high = mix(vec3f(0.05, 0.36, 0.46), vec3f(0.012, 0.055, 0.15), smoothstep(0.0, 0.7, deep));
  let low = mix(vec3f(0.006, 0.09, 0.17), vec3f(0.002, 0.007, 0.028), smoothstep(0.0, 0.6, deep));
  var col = mix(low, high, pow(up, 1.7));
  col += mix(low, high, 0.5) * (cloud(p * 1.6 + vec2f(uniforms.now.x * 0.012, uniforms.tint.w * 0.4)) - 0.5) * 0.7;
  // A breath of the cover's color in the open water.
  let grey = dot(col, vec3f(0.3, 0.59, 0.11));
  col += uniforms.other.rgb * grey * 0.22 * (0.4 + uniforms.now.w);
  return col;
}

// Shafts of sun through the waves. They fan out from a place above the picture.
fn rays(p: vec2f) -> f32 {
  let t = uniforms.now.x;
  let sun_at = vec2f(0.28 + 0.05 * sin(t * 0.03), 1.15);
  let d = p - sun_at;
  let angle = atan2(d.x, -d.y);
  let a = noise(vec2f(angle * 9.0 + t * 0.045, t * 0.05));
  let b = noise(vec2f(angle * 23.0 - t * 0.07, t * 0.08 + 9.0));
  let shaft = smoothstep(0.38, 0.98, a * 0.62 + b * 0.42);
  return shaft * exp(-length(d) * 1.25) * (1.0 - smoothstep(0.15, 0.85, uniforms.place.x));
}

// A great whale, far off, on its slow way through the picture.
fn whale(p: vec2f, col: vec3f) -> vec3f {
  let much = uniforms.place.w;
  if (much <= 0.003) {
    return col;
  }
  let way = sign(uniforms.other.w);
  var q = (p - uniforms.place.yz) / 0.62;
  q.x *= way;
  if (abs(q.x) > 1.45 || abs(q.y) > 0.6) {
    return col;
  }
  let t = uniforms.now.x * 0.34;
  // Head at the right, x = 1. The tail beats up and down.
  let back = clamp((0.55 - q.x) / 1.6, 0.0, 1.0);
  q.y -= 0.12 * back * back * sin(t - back * 1.6);
  let s = clamp((q.x + 0.98) / 1.98, 0.0, 1.0);
  let upper = 0.013 + 0.2 * pow(s, 0.8) * pow(max(1.0 - s, 0.0), 0.36);
  let lower = 0.013 + 0.31 * pow(s, 1.25) * pow(max(1.0 - s, 0.0), 0.42);
  let soft = 0.009;
  let inside = step(-1.0, q.x) * step(q.x, 1.0);
  var body = (1.0 - smoothstep(-soft, soft, max(q.y - upper, -q.y - lower))) * inside;
  // A small bent fin on the back, far behind.
  let f = q - vec2f(-0.46, upper - 0.004);
  let bent = f.x + f.y * (0.5 + 9.0 * f.y);
  body = max(body, (1.0 - smoothstep(-soft, soft, max(abs(bent) - 0.045 * (1.0 - f.y / 0.05), f.y - 0.05))) * step(0.0, f.y));
  // The flukes lie flat, and one sees them a little from the side as they beat.
  let beat = cos(t - 1.6);
  for (var j = 0; j < 2; j++) {
    let far_one = f32(j);
    let tip = vec2f(-0.27 - 0.03 * far_one, (0.13 - 0.2 * far_one) * (0.75 + 0.25 * beat));
    let k = q - vec2f(-0.96, 0.0);
    let u = clamp(dot(k, tip) / dot(tip, tip), 0.0, 1.0);
    let curve = tip * u + vec2f(0.055 * u * (1.0 - u), 0.0);
    let w = 0.052 * (1.0 - u) * (0.35 + 1.6 * u) + 0.004;
    body = max(body, 1.0 - smoothstep(-soft, soft, length((k - curve) * vec2f(0.62, 1.0)) - w));
  }
  // The long arm below.
  let g = q - vec2f(0.38, -0.13);
  let turn = -2.35 + 0.18 * sin(t * 0.7);
  let r = vec2f(g.x * cos(turn) + g.y * sin(turn), -g.x * sin(turn) + g.y * cos(turn));
  let fin = max(abs(r.y - 0.05 * r.x * r.x) - 0.05 * sqrt(max(1.0 - r.x / 0.46, 0.0)) * smoothstep(-0.05, 0.12, r.x), r.x - 0.46);
  let arm = (1.0 - smoothstep(-soft, soft, fin)) * step(-0.04, r.x);
  // Light lies on the back, and the pale throat has long folds.
  let round = clamp((q.y + lower) / max(upper + lower, 0.01), 0.0, 1.0);
  let folds = (0.75 + 0.25 * sin((q.y + 0.02 * q.x) * 210.0)) * smoothstep(0.1, 0.5, q.x) * (1.0 - smoothstep(0.2, 0.48, round));
  let above = vec3f(0.05, 0.17, 0.23) * (1.15 - 0.75 * uniforms.place.x);
  var skin = col * (0.3 + 0.3 * round);
  skin += above * (pow(round, 3.0) * 0.55 + smoothstep(0.86, 1.0, round) * 0.45 + folds * 0.22);
  skin *= 0.72 + 0.56 * cloud(q * vec2f(9.0, 21.0));
  let eye = length((q - vec2f(0.66, -0.045)) * vec2f(1.0, 1.25));
  skin = mix(skin, col * 0.12, 1.0 - smoothstep(0.008, 0.016, eye));
  var out = mix(col, skin, body * much);
  out = mix(out, col * 0.5 + vec3f(0.006, 0.022, 0.034) * (1.0 + r.x), arm * much);
  return out;
}

// Where the melody was at a place across the picture: new notes come in at the right.
fn tune(x: f32) -> f32 {
  let at = clamp(x, 0.0, 1.0) * 31.0;
  let i = i32(floor(at));
  let j = min(i + 1, 31);
  let a = uniforms.melody[i / 4][i % 4];
  let b = uniforms.melody[j / 4][j % 4];
  let f = fract(at);
  return mix(a, b, f * f * (3.0 - 2.0 * f));
}

// Small lights in the water. Those near the melody, or in a wave, wake up.
fn plankton(p: vec2f, aspect: f32, px: f32) -> vec3f {
  let t = uniforms.now.x;
  var out = vec3f(0.0);
  let line = (tune(p.x / aspect + 0.5) - 0.5) * 0.62 - 0.02;
  for (var k = 0; k < 4; k++) {
    let far = f32(k);
    let grid = 9.0 + far * 6.5;
    // What is nearer goes by faster, up as the eye sinks.
    var q = p + vec2f(0.03 * sin(t * 0.11 + far * 2.0) + t * 0.004 * (4.0 - far), uniforms.tint.w * (0.42 - 0.085 * far));
    q += 0.02 * vec2f(sin(q.y * 7.0 + t * 0.31), cos(q.x * 6.0 - t * 0.23));
    let g = q * grid;
    let c = vec2i(floor(g));
    for (var n = 0; n < 2; n++) {
      let h = rand(c.x + k * 311, c.y + n * 77);
      if (rand(c.x + k * 97, c.y + n * 41 + 5) > 0.62 - 0.08 * far) {
        continue;
      }
      let spot = vec2f(0.15) + 0.7 * vec2f(h, rand(c.x + 13, c.y + k * 131 + n * 7));
      let f = (g - vec2f(c) - spot) / grid;
      let d = length(f);
      // It ends before the next square begins.
      let room = 1.0 - smoothstep(0.55, 1.0, max(abs(g.x - f32(c.x) - 0.5), abs(g.y - f32(c.y) - 0.5)) * 2.0);
      let size = (0.0008 + 0.0026 * h * h * h) * (1.25 - 0.2 * far) + px * 0.35;
      let glint = 0.5 + 0.5 * sin(t * (0.5 + h * 1.7) + h * 40.0);
      let near = p.y - line - (h - 0.5) * 0.16;
      let heard = exp(-near * near * 150.0) * (0.15 + 1.25 * uniforms.sound.y);
      let ring = abs(distance(p, place(uniforms.burst.xy)) - uniforms.burst.z * 0.62);
      let woken = uniforms.burst.w * exp(-ring * ring * 160.0) * exp(-uniforms.burst.z * 0.9);
      let shine = 0.05 + 0.1 * glint * h + heard * (0.35 + 0.65 * glint) + woken * 1.6 + uniforms.sound.z * 0.22 * step(0.72, h) * glint;
      let hue = mix(mix(vec3f(0.35, 0.85, 1.0), mix(uniforms.other.rgb, uniforms.tint.rgb, step(0.6, h)), 0.75), vec3f(0.75, 0.95, 1.0), 0.18);
      out += hue * shine * (exp(-d * d / (size * size)) + 0.16 * room * exp(-d / (size * 3.4)));
    }
  }
  return out;
}

struct Jelly { light: vec3f, veil: f32 };

// One jellyfish. Up is the way that it swims, and one is the half of its width.
fn jelly(i: i32, p: vec2f, px: f32) -> Jelly {
  let base = i * 12;
  let a = uniforms.jellies[base];
  let b = uniforms.jellies[base + 1];
  let c = uniforms.jellies[base + 2];
  let e0 = uniforms.jellies[base + 3];
  var none: Jelly;
  none.light = vec3f(0.0);
  none.veil = 0.0;
  let size = a.z;
  let d = (p - place(a.xy)) / max(size, 0.0001);
  if (size <= 0.0 || dot(d, d) > 40.0) {
    return none;
  }
  let co = cos(a.w);
  let si = sin(a.w);
  var q = vec2f(d.x * co - d.y * si, d.x * si + d.y * co);
  let top = b.x;
  let phase = b.w;
  let seed = i32(c.x);
  let far = c.z;
  let glow = c.w;
  let bead = e0.x;
  let blur = px / size * 1.2 + 0.012 + far * 0.05;
  let mine = mix(vec3f(0.42, 0.78, 1.0), mix(uniforms.tint.rgb, uniforms.other.rgb, c.y), 0.86) * 1.15;
  let pale = mix(mine, vec3f(0.86, 0.96, 1.0), 0.24);

  // The soft bell. In a turn the whole of it bends, and the crown closes before the rim.
  let tall = 0.74 + 0.2 * top;
  let hem = -0.3 - 0.09 * top;
  q.x += e0.y * (q.y - 0.1) * (q.y - 0.1);
  let v = clamp((tall - q.y) / (tall - hem), 0.0, 1.0);
  let side_of = clamp(q.x * 0.6 + 0.5, 0.0, 1.0);
  let rim = mix(b.y, b.z, side_of * side_of * (3.0 - 2.0 * side_of));
  let shut = mix(top, rim, smoothstep(0.15, 0.95, v));
  let dome = min(v * 1.22, 1.0);
  let v3 = v * v * v;
  var half = 1.0 * sqrt(max(1.0 - (1.0 - dome) * (1.0 - dome), 0.0));
  half *= (1.0 - 0.33 * shut) * (1.0 - (0.07 + 0.15 * rim) * v3 * v3);
  let mouth_wide = (1.0 - 0.33 * rim) * (0.93 - 0.15 * rim);
  let turn = asin(clamp(q.x / max(half, 0.02), -1.0, 1.0));
  let lobes = 0.035 * abs(cos(turn * 7.0 + 0.4));
  // A wave runs round the rim.
  let ruffle = (0.022 + 0.05 * abs(rim - top)) * sin(turn * 3.0 - phase * 1.7) + 0.05 * (b.z - b.y) * sin(turn);
  let bottom = hem - 0.07 * cos(turn) + lobes + ruffle;
  let edge = max(max((abs(q.x) - half) * 0.9, bottom - q.y), q.y - tall);
  let bell = 1.0 - smoothstep(-blur, blur, edge);
  var light = vec3f(0.0);
  var veil = 0.0;
  if (bell > 0.001) {
    let out = clamp(abs(q.x) / max(half, 0.02), 0.0, 1.0);
    let crownward = 1.0 - v;
    // A clear skin is brightest where one looks along it.
    let skin = pow(max(out, crownward), 5.0) * 0.75 + 0.1;
    let ribs = pow(abs(cos(turn * 8.0)), 26.0) * (0.4 + 0.6 * v) * smoothstep(-0.05, 0.3, 1.0 - v);
    let spots = smoothstep(0.62, 0.8, noise(vec2f(turn * 6.0 + f32(seed), v * 9.0))) * 0.16;
    let shine = q - vec2f(-0.22 * (1.0 - 0.3 * top), tall * 0.72);
    light += mine * (0.16 + 0.12 * crownward) + pale * (skin + exp(-dot(shine, shine) * 9.0) * 0.4) * 0.72 + mine * (ribs * 0.2 + spots);
    let seam = exp(-pow((q.y - bottom) / 0.045, 2.0));
    light += pale * seam * (0.55 + 0.9 * glow);
    // The muscle: a band that lights up where the bell just closes.
    let band = exp(-pow((v - 0.35 - 0.6 * clamp(1.0 - top, 0.0, 1.0)) * 4.0, 2.0)) * max(top, 0.0);
    light += mine * band * 0.22;
    // Four rings inside, which light up with the bass.
    for (var j = 0; j < 4; j++) {
      let k = (f32(j) - 1.5);
      let sway = 0.03 * sin(phase * 0.8 + k * 1.3);
      let at = vec2f(k * 0.27 * (1.0 - 0.3 * top) + sway, tall * (0.32 + 0.09 * (1.5 - abs(k))) + 0.5 * sway * k);
      let e = (q - at) * vec2f(1.0 / ((0.19 - 0.035 * abs(k)) * (1.0 - 0.22 * top)), 6.2 - 1.0 * top);
      let ring = abs(length(e) - 0.72);
      light += mix(mine, vec3f(1.0, 0.82, 0.72), 0.22) * (exp(-ring * ring * 16.0) * 0.55 + exp(-dot(e, e) * 0.9) * 0.3) * (0.3 + 1.5 * glow);
    }
    // The inside at the hem, seen from a little below.
    let mouth = length(vec2f(q.x / (mouth_wide * 0.92), (q.y - hem - 0.03) / 0.13));
    light += mine * (1.0 - smoothstep(0.55, 1.0, mouth)) * 0.14;
    light *= bell;
    veil = bell * (0.34 + 0.3 * skin);
  }

  // What trails hangs on a line that the water bends. Each point of the picture
  // gets its place along that line (s) and beside it (x), softly over the joints.
  var s = 0.0;
  var beside = 0.0;
  var wide = 0.0;
  var all = 0.0;
  var nearest = 100.0;
  for (var k = 0; k < 7; k++) {
    let m = uniforms.jellies[base + 4 + k];
    let n = uniforms.jellies[base + 5 + k];
    let way = n.xy - m.xy;
    let long = max(length(way), 0.001);
    let t = way / long;
    let r = d - m.xy;
    let lowest = select(0.0, -1.0, k == 0);
    let along = dot(r, t) / long;
    let u = clamp(along, lowest, 1.0);
    let off = r - way * u;
    let dd = dot(off, off) + 0.002;
    let w = 1.0 / (dd * dd * dd);
    nearest = min(nearest, dd);
    s += w * (f32(k) + u) * 0.7;
    beside += w * (-r.x * t.y + r.y * t.x);
    wide += w * mix(m.z, n.z, clamp(u, 0.0, 1.0));
    all += w;
  }
  s /= all;
  beside /= all;
  // How far open the bell was as the water here left it.
  let open = wide / all;
  if (nearest < 3.4 && s > -0.25) {
    let hem_at = max(s, 0.0);
    // Four frilled arms in the middle.
    for (var j = 0; j < 4; j++) {
      let h = rand(seed + j, 21);
      let long = 2.3 + 1.2 * h;
      if (s > long) {
        continue;
      }
      let u = hem_at / long;
      let root = (f32(j) - 1.5) * 0.17 * (0.75 + 0.3 * open);
      let wave = 0.21 * u * sin(s * (1.7 + 0.5 * h) - phase * (0.8 + 0.3 * h) + h * 6.0) + 0.07 * u * sin(s * 4.3 - phase * 1.7 + h * 17.0);
      let x = beside - root * (1.0 - 0.3 * u) - wave;
      let frill = 0.6 + 0.4 * sin(s * 21.0 + 3.0 * sin(s * 6.0 + h * 9.0) - phase * 1.3 + x * 12.0);
      let w = (0.14 * (1.0 - u) + 0.018) * (0.7 + 0.45 * frill) * (0.85 + 0.25 * sin(s * 2.4 - phase * 1.1 + h * 4.0));
      let body = 1.0 - smoothstep(w * 0.35, w + blur, abs(x));
      let line = exp(-pow((abs(x) - w * 0.8) / (0.018 + blur), 2.0));
      let fade = pow(1.0 - u, 0.7) * smoothstep(-0.2, 0.05, s);
      light += (mine * body * (0.12 + 0.2 * frill) + pale * line * 0.24) * fade * (0.7 + 0.6 * glow) * (1.0 - bell * 0.6);
      veil = max(veil, body * fade * 0.25);
    }
    // Thin threads from the rim. They spread as it opens and draw together at a push.
    for (var j = 0; j < 13; j++) {
      let h = rand(seed + j, 57);
      let g = rand(seed + j, 91);
      let long = 3.1 + 1.7 * h;
      if (s > long) {
        continue;
      }
      let u = hem_at / long;
      let round = (f32(j) + 0.5) / 13.0 * 3.1416 - 1.5708;
      let near_rim = exp(-hem_at * 1.6);
      let root = sin(round) * mix(0.5 + 0.44 * open, mouth_wide, near_rim);
      let wave = (0.02 + 0.3 * u) * sin(s * (1.0 + 0.6 * g) - phase * (0.7 + 0.45 * h) + h * 6.3 + f32(j) * 0.45) * (1.0 - near_rim) + 0.09 * u * sin(s * (3.1 + g) - phase * 1.6 + g * 21.0);
      let x = beside - root * (1.0 - 0.35 * u) - wave;
      let w = 0.011 * (1.0 - 0.6 * u) + px / size * 0.55 + far * 0.02;
      let thread = exp(-x * x / (w * w));
      let spot = exp(-pow((s - bead * (0.85 + 0.3 * h)) * 2.6, 2.0));
      let knots = 0.75 + 0.25 * sin(s * 34.0 + h * 20.0);
      let fade = pow(1.0 - u, 0.8) * smoothstep(-0.12, 0.02, s + 0.05 * cos(round));
      light += mix(mine, pale, 0.3) * thread * fade * (0.34 * knots * (0.6 + 0.4 * cos(round)) + spot * 1.3) * (1.0 - bell * 0.8);
      light += mine * exp(-abs(x) * 16.0) * spot * fade * 0.2;
    }
  }
  // Water between lies over what is far away.
  let clear = mix(1.0, 0.3, far);
  light *= clear * (0.62 + 0.5 * glow);
  // A soft light around the bell.
  let halo = 1.0 - smoothstep(0.8, 2.3, length(d));
  light += mine * exp(-length(q - vec2f(0.0, 0.2)) * 1.7) * (0.05 + 0.2 * glow) * clear * halo;
  var it: Jelly;
  it.light = light;
  it.veil = veil * clear;
  return it;
}

fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  var col = water(p, aspect);
  let sun = rays(p);
  col += vec3f(0.1, 0.42, 0.46) * sun * (0.75 + 0.35 * uniforms.sound.x);
  col = whale(p, col);
  col += vec3f(0.05, 0.2, 0.24) * sun * 0.35;
  // Far ones first: they come in this order.
  var small = plankton(p, aspect, px);
  for (var i = 0; i < 7; i++) {
    let one = jelly(i, p, px);
    col = mix(col, col * 0.6, one.veil * 0.6) + one.light;
    small *= 1.0 - one.veil * 0.7;
  }
  col += small;
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.75;
  col = 1.0 - exp(-col * 1.45);
  col += (rand(i32(uv.x * nsh.size.x * nsh.scale), i32(uv.y * nsh.size.y * nsh.scale)) - 0.5) / 255.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
