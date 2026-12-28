/**
 * The deep sea. Light falls from above and gives way to the dark as the eye
 * sinks. Jellyfish are clear bells with arms that trail behind their way, and
 * small lights in the water follow the melody. All shapes are formulas, so that
 * nothing has to be loaded.
 */
export const deepShader = /* wgsl */ `
struct Uniforms {
  jellies: array<vec4f, 21>,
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
  let a = uniforms.jellies[i * 3];
  let b = uniforms.jellies[i * 3 + 1];
  let c = uniforms.jellies[i * 3 + 2];
  var none: Jelly;
  none.light = vec3f(0.0);
  none.veil = 0.0;
  let size = a.z;
  if (size <= 0.0) {
    return none;
  }
  let d = p - place(a.xy);
  if (length(d) > size * 6.6) {
    return none;
  }
  let co = cos(a.w);
  let si = sin(a.w);
  var q = vec2f(d.x * co + d.y * si, -d.x * si + d.y * co) / size;
  if (q.y > 1.5 || abs(q.x) > 2.6) {
    return none;
  }
  let squeeze = b.x;
  let phase = b.y;
  let bend = b.z;
  let glow = b.w;
  let seed = i32(c.x);
  let far = c.z;
  let blur = px / size * 1.2 + 0.012 + far * 0.05;
  let mine = mix(vec3f(0.42, 0.78, 1.0), mix(uniforms.tint.rgb, uniforms.other.rgb, c.y), 0.86) * 1.15;
  let pale = mix(mine, vec3f(0.86, 0.96, 1.0), 0.24);

  // The bell: narrow and tall as it pushes, wide and flat as it glides.
  let wide = 1.02 - 0.27 * squeeze;
  let tall = 0.76 + 0.17 * squeeze;
  let hem = -0.24 - 0.1 * squeeze;
  var half = wide * sqrt(max(1.0 - pow(max(q.y, 0.0) / tall, 2.0), 0.0));
  let under = clamp(-q.y / -hem, 0.0, 1.0);
  half = select(half, wide * (1.0 - (0.06 + 0.2 * squeeze) * under * under), q.y < 0.0);
  let turn = asin(clamp(q.x / max(half, 0.02), -1.0, 1.0));
  let lobes = 0.035 * abs(cos(turn * 7.0 + 0.4));
  let bottom = hem + 0.07 * cos(turn) * -1.0 + lobes;
  let side = abs(q.x) - half;
  let edge = max(max(side, bottom - q.y), q.y - tall);
  let bell = 1.0 - smoothstep(-blur, blur, edge);
  var light = vec3f(0.0);
  var veil = 0.0;
  if (bell > 0.001) {
    let out = clamp(abs(q.x) / max(half, 0.02), 0.0, 1.0);
    let dome = clamp(q.y / tall, 0.0, 1.0);
    // A clear skin is brightest where one looks along it.
    let skin = pow(max(out, dome), 5.0) * 0.75 + 0.1;
    let ribs = pow(abs(cos(turn * 8.0)), 26.0) * (0.4 + 0.6 * (1.0 - dome)) * smoothstep(-0.25, 0.1, q.y + 0.2);
    let spots = smoothstep(0.62, 0.8, noise(vec2f(turn * 6.0 + f32(seed), q.y * 9.0))) * 0.16;
    // The light of the sun, or of the night above, on the crown.
    let crown = exp(-dot(q - vec2f(-0.22, tall * 0.72), q - vec2f(-0.22, tall * 0.72)) * 9.0);
    light += mine * (0.16 + 0.12 * dome) + pale * (skin + crown * 0.4) * 0.72 + mine * (ribs * 0.2 + spots);
    let seam = exp(-pow((q.y - bottom) / 0.045, 2.0));
    light += pale * seam * (0.55 + 0.9 * glow);
    // Four rings inside, which light up with the bass.
    for (var j = 0; j < 4; j++) {
      let k = (f32(j) - 1.5);
      let at = vec2f(k * 0.27 * wide, 0.24 + 0.07 * (1.5 - abs(k)) + 0.06 * squeeze);
      let e = (q - at) * vec2f(1.0 / (0.19 - 0.035 * abs(k)), 6.2);
      let ring = abs(length(e) - 0.72);
      light += mix(mine, vec3f(1.0, 0.82, 0.72), 0.22) * (exp(-ring * ring * 16.0) * 0.55 + exp(-dot(e, e) * 0.9) * 0.3) * (0.3 + 1.5 * glow);
    }
    // The inside at the hem, seen from a little below.
    let mouth = length(vec2f(q.x / (wide * 0.86), (q.y - hem - 0.03) / 0.13));
    light += mine * (1.0 - smoothstep(0.55, 1.0, mouth)) * 0.14;
    light *= bell;
    veil = bell * (0.34 + 0.3 * skin);
  }

  // What trails: the water keeps it back, so a wave runs down each arm.
  let s = (hem + 0.1 - q.y);
  if (s > 0.0 && s < 5.4) {
    let lag = bend * s * s * 0.055;
    if (abs(q.x - lag) < 1.35 + s * 0.12) {
      // Four frilled arms in the middle.
      for (var j = 0; j < 4; j++) {
        let h = rand(seed + j, 21);
        let long = 2.2 + 1.1 * h;
        if (s > long) {
          continue;
        }
        let u = s / long;
        let root = (f32(j) - 1.5) * 0.17 * wide;
        let wave = 0.13 * u * sin(s * 2.1 - phase * 1.15 + h * 6.0) + 0.05 * u * sin(s * 4.7 - phase * 1.9 + h * 17.0);
        let x = q.x - root * (1.0 - 0.45 * u) - lag - wave;
        let frill = 0.6 + 0.4 * sin(s * 21.0 + 3.0 * sin(s * 6.0 + h * 9.0) - phase * 0.8 + x * 12.0);
        let w = (0.135 * (1.0 - u) + 0.018) * (0.7 + 0.45 * frill);
        let body = 1.0 - smoothstep(w * 0.35, w + blur, abs(x));
        let rim = exp(-pow((abs(x) - w * 0.8) / (0.018 + blur), 2.0));
        let fade = pow(1.0 - u, 0.7) * smoothstep(0.0, 0.12, s);
        light += (mine * body * (0.12 + 0.2 * frill) + pale * rim * 0.24) * fade * (0.7 + 0.6 * glow) * (1.0 - bell * 0.6);
        veil = max(veil, body * fade * 0.25);
      }
      // Thin threads from the hem. A bead of light runs down each on a strong beat.
      for (var j = 0; j < 13; j++) {
        let h = rand(seed + j, 57);
        let long = 3.0 + 2.3 * h;
        if (s > long) {
          continue;
        }
        let u = s / long;
        let round = (f32(j) + 0.5) / 13.0 * 3.1416 - 1.5708;
        let root = sin(round) * wide * 0.94;
        let wave = (0.03 + 0.17 * u) * sin(s * 1.55 - phase * 1.05 + h * 6.3 + f32(j) * 0.35) + 0.06 * u * sin(s * 3.9 - phase * 1.7 + h * 21.0);
        let x = q.x - root * (1.0 - 0.3 * u) - lag * (0.85 + 0.3 * h) - wave;
        let w = 0.011 * (1.0 - 0.6 * u) + px / size * 0.55 + far * 0.02;
        let thread = exp(-x * x / (w * w));
        let bead = exp(-pow((s - c.w * (0.85 + 0.3 * h)) * 2.6, 2.0));
        let knots = 0.75 + 0.25 * sin(s * 34.0 + h * 20.0);
        let fade = pow(1.0 - u, 0.8);
        light += mix(mine, pale, 0.3) * thread * fade * (0.34 * knots * (0.6 + 0.4 * cos(round)) + bead * 1.4) * (1.0 - bell * 0.75);
        light += mine * exp(-abs(x) * 16.0) * bead * fade * 0.2;
      }
    }
  }
  // Water between lies over what is far away.
  let clear = mix(1.0, 0.3, far);
  light *= clear * (0.62 + 0.5 * glow);
  // A soft light around the bell.
  let room = (1.0 - smoothstep(0.75, 1.5, q.y)) * (1.0 - smoothstep(1.3, 2.6, abs(q.x))) * (1.0 - smoothstep(1.6, 4.5, -q.y));
  light += mine * exp(-length(q - vec2f(0.0, 0.2)) * 1.7) * (0.05 + 0.2 * glow) * clear * room;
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
