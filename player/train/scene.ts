/**
 * A seat by the window of a train. Outside, each layer lies at its real distance
 * in meters and moves past by it, so that the far hills stand and the near trees
 * run. Inside, soft shapes are lit by the lamp and by what light comes in.
 */
export const trainShader = /* wgsl */ `
struct Uniforms {
  now: vec4f,
  skyTop: vec4f,
  skyMid: vec4f,
  skyLow: vec4f,
  landLight: vec4f,
  sun: vec4f,
  land: vec4f,
  places: vec4f,
  sound: vec4f,
  more: vec4f,
  leafA: vec4f,
  leafB: vec4f,
  leafC: vec4f,
  grass: vec4f,
  cloth: vec4f,
  other: vec4f,
  stars: array<vec4f, 20>,
};

const FOCAL = 0.9;
// The eye is this many meters above the land.
const EYE = 4.0;
const TAU = 6.2831853;
const LAMP = vec3f(1.0, 0.62, 0.27);

fn rand(a: i32, b: i32) -> f32 {
  var n = bitcast<u32>(a) * 1597334677u ^ (bitcast<u32>(b) + 71u) * 3812015801u;
  n = (n ^ (n >> 15u)) * 2246822519u;
  return f32((n ^ (n >> 13u)) >> 8u) / 16777215.0;
}
fn noise(p: vec2f) -> f32 {
  let c = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(rand(c.x, c.y), rand(c.x + 1, c.y), s.x), mix(rand(c.x, c.y + 1), rand(c.x + 1, c.y + 1), s.x), s.y);
}
fn clouds(p: vec2f) -> f32 {
  return noise(p) * 0.52 + noise(p * 2.03 + 11.0) * 0.27 + noise(p * 4.1 + 5.0) * 0.14 + noise(p * 8.3 + 2.0) * 0.07;
}
fn line(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
fn box(p: vec2f, half: vec2f) -> f32 {
  let d = abs(p) - half;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0);
}
fn oval(p: vec2f, r: vec2f) -> f32 {
  let k = length(p / r);
  return (k - 1.0) * min(r.x, r.y);
}
fn soft(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
fn turn(p: vec2f, a: f32) -> vec2f {
  return vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a));
}
fn cover(d: f32, blur: f32) -> f32 {
  return 1.0 - smoothstep(-blur, blur, d);
}
fn over(under: vec3f, layer: vec4f) -> vec3f {
  return mix(under, layer.rgb, layer.a);
}

// ---- Outside ----

fn way() -> f32 { return uniforms.now.z; }
fn night() -> f32 { return uniforms.skyTop.w; }
fn mist() -> f32 { return uniforms.skyMid.w; }
fn rain() -> f32 { return uniforms.skyLow.w; }
fn falling() -> f32 { return max(uniforms.skyLow.w, uniforms.landLight.w); }

fn haze() -> vec3f {
  let col = mix(uniforms.skyLow.rgb, uniforms.skyMid.rgb, 0.42);
  let gray = vec3f(dot(col, vec3f(0.33)));
  return mix(col, gray * vec3f(0.95, 0.98, 1.04), 0.55 * max(falling(), mist() * 0.7));
}

// Air between the eye and something this many meters away.
fn moonlit(col: vec3f, d: f32) -> vec3f {
  return col * (1.0 + 0.9 * night()) + vec3f(0.045, 0.066, 0.115) * night() * (1.0 - 0.6 * falling()) * (0.6 + 0.8 * d);
}
fn far_off(col: vec3f, depth: f32) -> vec3f {
  let thick = 1.0 / mix(5200.0, 260.0, mist() * mist()) + falling() / 1500.0;
  return mix(col, haze(), 1.0 - exp(-depth * thick));
}

fn sky(q: vec2f, px: f32) -> vec3f {
  let t = uniforms.now.x;
  let up = clamp(q.y / 0.52, 0.0, 1.0);
  var col = mix(uniforms.skyLow.rgb, uniforms.skyMid.rgb, smoothstep(0.0, 0.42, up));
  col = mix(col, uniforms.skyTop.rgb, smoothstep(0.22, 1.0, up));
  let dark = night() * (1.0 - 0.9 * max(falling(), mist() * 0.8));

  if (dark > 0.01) {
    // Stars twinkle with the high tones, each in its own time.
    for (var i = 0; i < 2; i++) {
      let grid = 24.0 + f32(i) * 21.0;
      let c = floor(q * grid);
      let id = vec2i(c) + i * 311;
      let h = rand(id.x, id.y);
      let at = (c + 0.15 + 0.7 * vec2f(rand(id.x, id.y + 57), rand(id.x + 91, id.y))) / grid;
      let blink = 0.62 + 0.38 * sin(t * (0.7 + h * 2.4) + h * 90.0) * (0.55 + uniforms.sound.y);
      let size = px * (0.55 + 0.75 * h * h);
      let star = exp(-pow(distance(q, at) / size, 1.4)) * smoothstep(0.42, 0.95, h) * (blink + uniforms.sound.y * 0.7 * step(0.8, h));
      col += mix(vec3f(0.75, 0.85, 1.0), vec3f(1.0, 0.86, 0.7), rand(id.x + 5, id.y)) * star * dark * smoothstep(0.0, 0.16, up) * 1.3;
    }
    let band = q.x * 0.55 + q.y - 0.38;
    let milk = exp(-band * band * 60.0) * clouds(q * vec2f(7.0, 9.0));
    col += vec3f(0.1, 0.11, 0.19) * milk * dark;
  }

  let sun = uniforms.sun;
  let day = 1.0 - night();
  let from_sun = distance(q, sun.xy);
  let clear = 1.0 - 0.85 * max(falling(), mist() * 0.7);
  let warm = mix(vec3f(1.0, 0.95, 0.82), vec3f(1.0, 0.62, 0.32), 1.0 - smoothstep(0.02, 0.4, sun.y));
  col += warm * day * clear * (0.42 * exp(-from_sun * 5.0) + 0.25 * exp(-from_sun * 16.0));
  col = mix(col, warm * 1.25 + 0.12, cover(from_sun - 0.036, px * 1.5) * day * clear);
  let m = q - sun.zw;
  let from_moon = length(m);
  let moon = cover(from_moon - 0.027, px * 1.4) * (0.82 + 0.18 * smoothstep(0.3, 0.7, clouds(m * 30.0 + 7.0)));
  col += vec3f(0.95, 0.93, 0.84) * night() * clear * (moon * 0.95 + 0.17 * exp(-from_moon * 22.0) + 0.1 * exp(-from_moon * 6.0));

  // Clouds that stand like hills over the horizon, and thin ones above. The light catches their edges.
  let high = max(q.y, 0.0) + 0.16;
  let wind = vec2f(way() * 0.00002 + t * 0.0022, 0.0);
  let cp = vec2f(q.x * 0.36 / high, 0.62 / high) * vec2f(2.4, 1.5) + wind * 7.0;
  let lit_from = normalize(mix(sun.zw, sun.xy, day) - q + vec2f(0.0, 0.02));
  let body = clouds(cp);
  let toward = clouds(cp + vec2f(lit_from.x, -lit_from.y) * 0.22);
  let much = mix(0.52, 0.2, max(falling(), mist() * 0.6)) + 0.08 * sin(way() * 0.0004 + uniforms.now.y);
  let dense = smoothstep(much, much + 0.2, body) * smoothstep(-0.01, 0.06, q.y);
  let edge = clamp((body - toward) * 4.6 + 0.45, 0.0, 1.0);
  let shade = mix(uniforms.skyMid.rgb, uniforms.skyTop.rgb, 0.45) * 0.95 + 0.02;
  let light = mix(uniforms.skyLow.rgb * 1.06, vec3f(1.0, 0.98, 0.95), day * smoothstep(0.1, 0.5, sun.y) * 0.75);
  let glow = warm * day * clear * exp(-from_sun * 4.5) * 0.3 + vec3f(0.3, 0.32, 0.4) * night() * exp(-from_moon * 7.0) * 0.4;
  var puff = mix(shade, light, edge) + glow * edge;
  puff = mix(puff, vec3f(dot(puff, vec3f(0.33))) * 0.92, falling() * 0.7);
  col = mix(col, puff, dense * mix(0.9, 0.55, night()));

  // White heaps far away, built of round puffs, with their tops in the light and their feet in the haze.
  if (q.y > -0.01 && q.y < 0.3) {
    let hx = q.x + wind.x * 0.8 + uniforms.now.y * 0.37;
    let rag = vec2f(clouds(vec2f(hx * 21.0, q.y * 25.0)), clouds(vec2f(hx * 21.0 + 40.0, q.y * 25.0))) - 0.5;
    var nearest = 1.0;
    var bright_ = 0.0;
    for (var k = 0; k < 3; k++) {
      let row = f32(k);
      let wide = 0.085 - 0.018 * row;
      for (var j = -1; j <= 1; j++) {
        let id = i32(floor(hx / wide)) + j;
        let big = smoothstep(0.42, 0.85, noise(vec2f(f32(id) * wide * 2.6, 5.0)));
        let own = rand(id + k * 57, 820);
        let size = wide * (0.42 + 0.42 * own) * (0.35 + 0.75 * big);
        let at = vec2f((f32(id) + 0.5 + 0.5 * (own - 0.5)) * wide, 0.008 + big * (0.028 + 0.045 * row) * (0.6 + 0.8 * rand(id, 830 + k)));
        let v = vec2f(hx, q.y) + rag * 0.034 - at;
        let d = length(v * vec2f(0.86, 1.0)) - size;
        let mine = clamp(0.42 + 0.62 * dot(v / max(size, 0.01), lit_from) + 0.5 * v.y / max(size, 0.01) + rag.x * 0.5, 0.0, 1.0);
        bright_ = mix(bright_, mine, clamp(0.5 + (nearest - d) / 0.016, 0.0, 1.0));
        nearest = min(nearest, d);
      }
    }
    var white_ = mix(mix(shade, uniforms.skyLow.rgb, 0.4), light, bright_) + glow * bright_ * 0.7;
    white_ = mix(white_, haze(), (1.0 - smoothstep(0.0, 0.085, q.y)) * 0.8);
    col = mix(col, white_, cover(nearest, 0.0035) * smoothstep(-0.004, 0.03, q.y) * mix(0.93, 0.4, night()) * (1.0 - 0.8 * max(falling(), mist())));
  }

  if (dark > 0.05) {
    for (var i = 0; i < 10; i++) {
      let place = uniforms.stars[i * 2];
      let move_ = uniforms.stars[i * 2 + 1];
      if (move_.w < 0.5 || place.z < 0.0) {
        continue;
      }
      let k = place.z / place.w;
      let head = place.xy + move_.xy * place.z;
      let along = normalize(move_.xy);
      let rel = q - head;
      let back = -dot(rel, along);
      let side = abs(rel.x * along.y - rel.y * along.x);
      let long = 0.3 * smoothstep(0.0, 0.35, k) + 0.01;
      if (back < -0.03 || back > long || side > 0.04) {
        continue;
      }
      let fade = smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.55, 1.0, k)) * move_.z * dark;
      let tail = pow(1.0 - clamp(back / long, 0.0, 1.0), 2.2) * step(0.0, back);
      let thin = px * (0.5 + 1.1 * tail);
      col += vec3f(0.8, 0.9, 1.0) * fade * (tail * exp(-pow(side / thin, 2.0)) * 1.3 + exp(-length(rel) / (px * 3.0)) * 1.2 + tail * exp(-side * 160.0) * 0.16);
    }
  }

  // A flock crosses the sky, each bird a small bow that opens and closes.
  if (uniforms.more.z >= 0.0 && night() < 0.5) {
    let f = uniforms.more.z;
    let center = vec2f(mix(0.95, -0.95, f), 0.2 + 0.1 * uniforms.more.w + 0.05 * sin(f * 5.0));
    if (distance(q, center) < 0.22) {
      for (var i = 0; i < 9; i++) {
        let k = f32((i + 1) / 2);
        let arm = f32(i % 2) * 2.0 - 1.0;
        let own = rand(i, 77);
        let at = center + vec2f(k * 0.034, arm * k * 0.016 + 0.005 * sin(t * 0.7 + own * 9.0)) + 0.006 * vec2f(own, -own);
        let b = q - at;
        let wing = sin(t * (5.0 + own) + own * 9.0) * 0.45 + 0.25;
        let bow = abs(b.y - abs(b.x) * wing + abs(b.x) * abs(b.x) * 26.0) - 0.0009;
        let bird = cover(max(bow, abs(b.x) - 0.0105), px * 0.8);
        col = mix(col, shade * 0.4, bird * 0.85 * (1.0 - night()));
      }
    }
  }
  return col;
}

// The nearest that the water comes.
fn shore_near() -> f32 {
  return mix(9000.0, 58.0, pow(clamp(uniforms.land.x * 1.05, 0.0, 1.0), 0.32)) * 0.88;
}

// A chain of hills this many meters away, and how high it is there.
fn ridge(x: f32, wide: f32, n: f32) -> f32 {
  return noise(vec2f(x / wide, n)) * 0.66 + noise(vec2f(x / wide * 2.7, n + 3.0)) * 0.25 + noise(vec2f(x / wide * 8.0, n + 7.0)) * 0.09;
}

// Leaves and needles in rows. Returns the color and how much it covers.
fn trees(q: vec2f, depth: f32, cell: f32, tall: f32, much_: f32, px: f32, n: i32) -> vec4f {
  // Nothing grows where the water begins.
  let much = much_ * step(depth * 1.2, shore_near());
  let m = depth / FOCAL;
  let x = q.x * m + way();
  let y = q.y * m + EYE;
  if (much < 0.01 || y > tall * 1.12 || y < -1.0) {
    return vec4f(0.0);
  }
  let blur = px * m * 1.2 + uniforms.more.x * 0.006;
  let sun_side = normalize(mix(uniforms.sun.zw, uniforms.sun.xy, 1.0 - night()) - q + vec2f(0.0, 0.25));
  var out = vec4f(0.0);
  let leaf_at = vec2f(x * 0.8 - y * 0.6, x * 0.6 + y * 0.8) / tall;
  let rough = noise(leaf_at * 11.0) * 0.7 + noise(leaf_at * 23.0 + 3.0) * 0.3 - 0.5;
  let fine = noise(leaf_at * 41.0) * 0.6 + noise(vec2f(leaf_at.y, -leaf_at.x) * 97.0 + 9.0) * 0.4 - 0.5;
  for (var j = -1; j <= 1; j++) {
    let id = i32(floor(x / cell)) + j;
    let r = rand(id, n);
    if (rand(id, n + 1) > much) {
      continue;
    }
    let at = (f32(id) + 0.5 + 0.7 * (rand(id, n + 2) - 0.5)) * cell;
    let grown = tall * (0.52 + 0.48 * r) * min(1.0, 0.5 + much);
    let bush = step(tall, 3.0);
    let kind = mix(rand(id, n + 3), 0.4 + 0.6 * rand(id, n + 3), bush);
    let c = vec2f(x - at, y);
    var d: f32;
    var col: vec3f;
    var light: f32;
    if (kind < 0.27) {
      // A fir, with branches that hang.
      let v = clamp(c.y / grown, 0.0, 1.0);
      let half = (1.0 - v) * grown * 0.24 * (0.66 + 0.34 * (1.0 - fract(v * 7.0)));
      d = max(abs(c.x) - half + rough * grown * 0.05, c.y - grown);
      col = mix(vec3f(0.09, 0.2, 0.13), vec3f(0.12, 0.23, 0.19), r);
      light = 0.62 + 0.5 * clamp(c.x / (half + 0.1) * sun_side.x, -0.6, 1.0) + fine * 0.35;
    } else {
      let crown = vec2f(0.0, grown * mix(0.63, 0.34, bush));
      let size = grown * mix(0.37, 0.56, bush);
      let l = (c - crown) * vec2f(mix(1.0, 0.72, bush), 1.0);
      d = length(l * vec2f(1.02, 0.94)) - size + (rough * 0.62 + fine * 0.3) * size;
      d = min(d, length(l - vec2f(size * 0.55 * (r - 0.5) * 2.0, -size * 0.35)) - size * 0.66 + rough * size * 0.5);
      let trunk = 9.0 * bush + max(abs(c.x + 0.02 * c.y) - grown * 0.018, max(c.y - grown * 0.5, -c.y));
      col = select(select(uniforms.leafA.rgb, uniforms.leafB.rgb, kind > 0.52), uniforms.leafC.rgb, kind > 0.8);
      col = mix(col, uniforms.grass.rgb * vec3f(0.6, 0.72, 0.6), 0.72 * bush);
      col *= 0.8 + 0.4 * r;
      light = 0.66 + 0.42 * dot(l / size, sun_side) + fine * 0.8 + rough * 0.35;
      if (trunk < d) {
        col = vec3f(0.16, 0.11, 0.09);
        light = 0.6;
      }
      d = min(d, trunk);
    }
    // Snow lies on what looks up.
    let top = smoothstep(0.1, 0.6, light) * smoothstep(0.35, 0.8, c.y / grown + fine * 0.5);
    col = mix(col, vec3f(0.92, 0.94, 1.0), uniforms.more.y * top * 0.75);
    let a = cover(d, blur);
    out = vec4f(mix(out.rgb, col * max(light, 0.12), a), max(out.a, a));
  }
  return vec4f(out.rgb * uniforms.landLight.rgb * 1.15, out.a);
}

// Houses with windows that light up in the evening. A town has high ones.
fn houses(q: vec2f, depth: f32, cell: f32, tall: f32, much_: f32, px: f32, n: i32) -> vec4f {
  let much = much_ * step(depth * 1.2, shore_near());
  let m = depth / FOCAL;
  let x = q.x * m + way();
  let y = q.y * m + EYE;
  if (much < 0.01 || y > tall * 1.5 || y < -1.0) {
    return vec4f(0.0);
  }
  let id = i32(floor(x / cell));
  let r = rand(id, n);
  if (rand(id, n + 1) > much) {
    return vec4f(0.0);
  }
  let half = cell * (0.26 + 0.18 * rand(id, n + 2));
  let c = vec2f(x - (f32(id) + 0.5) * cell, y);
  let high = tall * (0.35 + 0.65 * r * r);
  let blur = px * m * 1.1 + uniforms.more.x * 0.005;
  let gable = step(high, 13.0);
  let roof = max(c.y - high - (half * 1.12 - abs(c.x)) * 0.72 * gable, abs(c.x) - half * (1.0 + 0.12 * gable * step(high, c.y)));
  let a = cover(max(roof, -c.y - 1.0), blur);
  if (a <= 0.0) {
    return vec4f(0.0);
  }
  let wall = mix(vec3f(0.62, 0.55, 0.47), mix(vec3f(0.5, 0.33, 0.28), vec3f(0.42, 0.46, 0.52), step(0.6, rand(id, n + 4))), step(0.35, rand(id, n + 3)));
  var col = wall * (0.62 + 0.3 * smoothstep(-half, half, c.x * sign(uniforms.sun.x + 0.001)));
  if (gable > 0.5 && c.y > high) {
    col = mix(vec3f(0.34, 0.16, 0.13), vec3f(0.9, 0.93, 1.0), uniforms.more.y * 0.9);
  }
  col *= uniforms.landLight.rgb;
  // Windows: more of them as it gets dark, and each blinks a little with the high tones.
  let size = vec2f(3.2, 3.6) * (1.0 + 0.5 * step(300.0, depth));
  let w = vec2f(c.x + 40.0 * size.x, c.y) / size;
  let which = vec2i(floor(w));
  let f = abs(fract(w) - 0.5);
  let own = rand(which.x + id * 61, which.y + n);
  let pane = cover(max(f.x - 0.24, f.y - 0.26), 0.05 + blur * 0.3) * step(c.y, high - 0.6) * step(abs(c.x), half - 0.6);
  let evening = smoothstep(0.15, 0.75, 1.0 - dot(uniforms.landLight.rgb, vec3f(0.4)));
  let on = step(own, 0.2 + 0.48 * evening) * evening;
  let twinkle = 0.86 + 0.14 * sin(uniforms.now.x * (0.6 + own * 5.0) + own * 80.0) * (1.0 + 2.2 * uniforms.sound.y) + 0.4 * uniforms.sound.y * step(0.5, fract(own * 17.0));
  col = mix(col, col * 0.55 + uniforms.skyMid.rgb * 0.16, pane * (1.0 - on));
  col = mix(col, mix(vec3f(1.0, 0.68, 0.3), vec3f(1.0, 0.86, 0.6), fract(own * 7.0)) * twinkle * 1.1, pane * on);
  return vec4f(col, a);
}

fn land(q: vec2f, sky_: vec3f, px: f32) -> vec3f {
  var col = sky_;
  let t = uniforms.now.x;
  let light = uniforms.landLight.rgb;
  let sea = uniforms.land.x;
  let snow = uniforms.more.y;
  let white = vec3f(0.86, 0.9, 1.0) * light;

  // Mountains, blue with the air between.
  let far = 14000.0;
  let fx = q.x * far / FOCAL + way();
  let peak = (ridge(fx, 5200.0, 1.0) - 0.22) * 0.17 * (0.45 + 0.55 * uniforms.land.w) + 0.004;
  let rock = mix(haze() * 0.86, mix(uniforms.skyMid.rgb, uniforms.skyTop.rgb, 0.55), 0.55);
  let cap = smoothstep(0.055, 0.09, q.y + 0.03 * noise(vec2f(fx / 420.0, q.y * 90.0)));
  col = mix(col, mix(rock, mix(rock, uniforms.skyLow.rgb, 0.45), cap), cover(q.y - peak, px * 1.3) * (1.0 - 0.8 * mist()));

  // The plain. The sea comes nearer until it lies under the window.
  if (q.y < 0.0) {
    let depth = EYE * FOCAL / max(-q.y, 0.0005);
    let gx = q.x * depth / FOCAL + way();
    let clear = 1.0 - smoothstep(0.02, 0.3, px * depth * depth / (EYE * FOCAL) / 30.0);
    let field = noise(vec2f(gx / 85.0, depth / 26.0 + 9.0));
    var soil = mix(uniforms.grass.rgb, mix(uniforms.leafB.rgb, uniforms.grass.rgb, 0.55), smoothstep(0.42, 0.6, field) * 0.75);
    let near = 1.0 - smoothstep(14.0, 60.0, depth);
    // Tufts and stones close to the track, drawn long by the speed.
    soil *= 1.0 + near * (0.75 * noise(vec2f(gx / (0.5 + uniforms.more.x * 0.035), depth / 0.42)) - 0.38);
    let bloom = noise(vec2f(gx / 0.8, depth / 0.5) + 60.0) * noise(vec2f(gx / 14.0, depth / 5.0 + 3.0));
    soil = mix(soil, mix(vec3f(0.93, 0.88, 0.8), uniforms.cloth.rgb, 0.4), smoothstep(0.6, 0.72, bloom) * near * 0.45 * (1.0 - snow));
    // A path runs along, with two tracks of wheels.
    let lane = depth - 25.0 - 3.0 * sin(gx / 47.0) - 1.6 * sin(gx / 19.0);
    let path_ = (1.0 - smoothstep(1.5, 2.1, abs(lane))) * (0.72 + 0.28 * smoothstep(0.25, 0.6, abs(lane)));
    soil = mix(soil, vec3f(0.62, 0.49, 0.36) * (0.85 + 0.3 * noise(vec2f(gx / 2.5, depth))), path_ * 0.85);
    soil *= 0.72 + 0.36 * noise(vec2f(gx / 9.0, depth / 2.2)) * clear + 0.12 * field;
    // Hedges between the fields, and rows in some of them.
    let plot = vec2f(gx / 150.0 + 0.13 * sin(depth / 40.0), log(depth) * 2.6);
    let pid = floor(plot);
    let pr = rand(i32(pid.x), i32(pid.y) + 700);
    soil = mix(soil, mix(uniforms.leafB.rgb * vec3f(1.05, 1.0, 0.8), uniforms.grass.rgb * vec3f(0.62, 0.86, 0.6), step(0.5, pr)), 0.3 * step(0.35, fract(pr * 7.0)));
    let pf = abs(fract(plot) - 0.5);
    soil *= 1.0 - 0.3 * smoothstep(0.44, 0.49, pf.y) * smoothstep(20.0, 60.0, depth);
    soil = mix(soil * light, white, snow * (0.75 + 0.2 * field));
    var ground = far_off(soil, depth);

    let shore = shore_near() / 0.88 * (1.0 + 0.24 * (noise(vec2f(gx / 60.0, 4.0)) - 0.5));
    let wet = smoothstep(shore * 0.985, shore * 1.015, depth) * smoothstep(0.02, 0.1, sea);
    if (wet > 0.0) {
      let deep = clamp(-q.y * 3.4, 0.0, 1.0);
      var water = mix(uniforms.skyLow.rgb, uniforms.skyMid.rgb, smoothstep(0.0, 0.3, deep)) * 0.86;
      water = mix(water, uniforms.skyTop.rgb * 0.8 + vec3f(0.0, 0.03, 0.05) * light, smoothstep(0.15, 1.0, deep) * 0.8);
      // Long swells, and small waves on them that shorten towards the horizon.
      let d = log(depth) * 9.0;
      let wave = noise(vec2f(gx / (depth * 0.11 + 1.0) + t * 0.16, d * 3.1 - t * 0.35)) * 0.6 + noise(vec2f(gx / (depth * 0.035 + 0.4) - t * 0.3, d * 7.7 + t * 0.6)) * 0.4;
      water *= 0.86 + 0.3 * wave;
      let who = mix(uniforms.sun.z, uniforms.sun.x, 1.0 - night());
      let path = exp(-pow((q.x - who) / (0.035 + 0.42 * -q.y), 2.0));
      let shine = smoothstep(0.55, 0.86, wave) * (0.75 + 0.9 * uniforms.sound.y);
      let tone = mix(vec3f(0.78, 0.84, 1.0) * 0.5, mix(vec3f(1.0, 0.95, 0.85), vec3f(1.0, 0.66, 0.38), 1.0 - smoothstep(0.05, 0.4, uniforms.sun.y)), 1.0 - night());
      water += tone * (path * (shine * 0.95 + 0.14) + shine * 0.08) * (1.0 - 0.85 * max(falling(), mist()));
      let foam = smoothstep(0.55, 0.8, noise(vec2f(gx / 5.0, t * 0.25)) + 0.1) * exp(-abs(depth - shore * (1.03 + 0.02 * sin(t * 0.5))) / (shore * 0.02));
      water = mix(water, light * 0.95, foam * 0.6);
      ground = mix(ground, far_off(water, depth * 0.35), wet);
    }
    col = moonlit(ground, exp(q.y * 5.0));
  }

  // A boat with its light, far out.
  if (sea > 0.4) {
    let m = 1500.0 / FOCAL;
    let bx = q.x * m + way() + t * 2.0;
    let id = i32(floor(bx / 1700.0));
    let b = vec2f(bx - (f32(id) + 0.3 + 0.4 * rand(id, 5)) * 1700.0, (q.y + 0.0045) * m);
    let hull = max(abs(b.y - 2.0) - 2.4, abs(b.x) - 13.0 - b.y * 0.6);
    let sail = max(max(-b.x - 1.0, 4.0 - b.y), b.x * 1.6 + b.y - 31.0);
    let show = smoothstep(0.4, 0.8, sea) * (1.0 - mist());
    col = mix(col, far_off(vec3f(0.2, 0.17, 0.2) * light, 900.0), cover(hull, px * m) * show);
    col = mix(col, far_off(vec3f(0.96, 0.92, 0.86) * light, 900.0), cover(sail, px * m) * show);
    col += LAMP * exp(-length(b - vec2f(-2.0, 8.0)) / (px * m * 1.6)) * night() * show * 0.9;
  }

  // Two chains of hills with woods and fields on them.
  let inland = 1.0 - smoothstep(0.05, 0.7, sea);
  for (var i = 0; i < 2; i++) {
    let near = f32(i);
    let depth = mix(3600.0, 1150.0, near);
    let m = depth / FOCAL;
    let x = q.x * m + way();
    let high = ridge(x, mix(1500.0, 620.0, near), 20.0 + near * 9.0);
    let top = ((high - 0.12) * mix(560.0, 185.0, near) * (0.42 + 0.58 * uniforms.land.w) - 6.0) / m;
    let line_ = mix(-0.03, top, inland);
    let rough = noise(vec2f(x / 9.0, 3.0 + near)) * 7.0 / m;
    let a = cover(q.y - line_ - rough * 0.6, px * 1.2) * smoothstep(0.0, 0.06, inland) * step(-EYE / m * 1.6, q.y);
    if (a > 0.0) {
      let v = (line_ - q.y) * m;
      let grain = noise(vec2f(x + v * 0.8, v * 1.3 - x * 0.35) / 6.0) * 0.6 + noise(vec2f(x - v, v + x * 0.4) / 2.6) * 0.4;
      let wood = smoothstep(0.36, 0.66, noise(vec2f(x / 170.0, v / 46.0 + near * 7.0)) + 0.25 * uniforms.land.y + 0.22 * (grain - 0.5));
      let leaf = mix(uniforms.leafA.rgb, mix(uniforms.leafB.rgb, vec3f(0.12, 0.24, 0.17), smoothstep(0.3, 0.75, noise(vec2f(x / 23.0, v / 15.0 + 40.0))) * 0.8), noise(vec2f(x / 31.0, v / 20.0)));
      var hill = mix(uniforms.grass.rgb * (0.85 + 0.25 * noise(vec2f(x / 90.0, v / 12.0))), leaf * (0.48 + 0.75 * grain), wood);
      hill = mix(hill * light, white * (0.75 + 0.25 * grain), snow * mix(0.85, 0.4, wood));
      hill *= 0.8 + 0.4 * clamp((high - ridge(x + 60.0 * sign(uniforms.sun.x - q.x + 0.01), mix(1500.0, 620.0, near), 20.0 + near * 9.0)) * 9.0 + 0.5, 0.0, 1.0);
      hill = far_off(hill, depth * 0.62);
      // Mist lies in the valleys in the morning and the evening.
      hill = mix(hill, haze(), (1.0 - smoothstep(0.0, 26.0, q.y * m + EYE)) * 0.35);
      // Lonely farms with a light.
      let lamp = vec2f(x / 46.0, v / 13.0);
      let lc = floor(lamp);
      let lr = rand(i32(lc.x) + i * 900, i32(lc.y) + 12);
      let ld = length((fract(lamp) - 0.5) * vec2f(46.0, 13.0)) / m;
      hill += LAMP * step(0.93, lr) * night() * exp(-ld / (px * 1.5)) * (0.75 + 0.5 * sin(t * (1.0 + lr * 2.0) + lr * 70.0) * uniforms.sound.y);
      col = mix(col, hill, a);
    }
  }

  let town = uniforms.land.z;
  let dry = 1.0 - smoothstep(0.25, 0.6, sea);
  // At night the town lights the air above it.
  col += LAMP * vec3f(0.9, 0.8, 0.9) * town * dry * night() * 0.13 * exp(-abs(q.y) * 11.0) * (0.85 + 0.3 * uniforms.sound.z);
  var layer = houses(q, 640.0, 34.0, 46.0, town * 0.85 * dry, px, 300);
  col = over(col, vec4f(far_off(layer.rgb, 420.0), layer.a));
  layer = houses(q, 430.0, 25.0, 23.0, town * 0.9 * dry, px, 340);
  col = over(col, vec4f(far_off(layer.rgb, 260.0), layer.a));
  layer = trees(q, 330.0, 7.0, 19.0, (0.45 + 0.55 * uniforms.land.y) * dry, px, 360);
  col = over(col, vec4f(far_off(layer.rgb, 260.0), layer.a));
  layer = houses(q, 210.0, 27.0, 7.5, (0.12 + 0.6 * town + 0.16 * night()) * dry, px, 380);
  col = over(col, vec4f(far_off(layer.rgb, 130.0), layer.a));
  layer = trees(q, 135.0, 8.0, 15.0, (0.16 + 0.8 * uniforms.land.y) * (1.0 - smoothstep(0.5, 0.75, sea)), px, 400);
  col = over(col, vec4f(far_off(layer.rgb, 110.0), layer.a));
  layer = trees(q, 86.0, 11.0, 6.0, (0.3 + 0.45 * uniforms.land.y) * (1.0 - 0.75 * smoothstep(0.4, 0.8, sea)), px, 420);
  col = over(col, vec4f(far_off(layer.rgb, 70.0), layer.a));
  layer = houses(q, 92.0, 46.0, 6.4, (0.14 + 0.4 * town + 0.12 * night()) * (1.0 - smoothstep(0.3, 0.6, sea)), px, 430);
  col = over(col, vec4f(far_off(layer.rgb, 60.0), layer.a));
  layer = trees(q, 46.0, 13.0, 8.5, 0.16 + 0.3 * uniforms.land.y, px, 440);
  col = over(col, vec4f(far_off(layer.rgb, 40.0), layer.a));
  layer = trees(q, 33.0, 4.2, 2.1, 0.3 + 0.2 * uniforms.land.y, px, 450);
  col = over(col, vec4f(far_off(layer.rgb, 26.0), layer.a));
  // At night lamps stand along a road far out and along the path. They twinkle with the high notes.
  let shine_ = smoothstep(0.35, 0.8, 1.0 - dot(light, vec3f(0.4))) * (1.0 - 0.5 * mist());
  if (shine_ > 0.01) {
    let rm = 175.0 / FOCAL;
    let rx = (q.x * rm + way()) / 19.0;
    let ro = rand(i32(floor(rx)), 480);
    let rp = vec2f((fract(rx) - 0.5) * 19.0, q.y * rm + EYE - 5.0);
    let blink = 0.8 + 0.2 * sin(t * (0.8 + ro * 2.5) + ro * 60.0) + 0.9 * uniforms.sound.y * step(0.45, fract(ro * 9.0));
    col += mix(LAMP, vec3f(1.0, 0.85, 0.62), ro) * shine_ * dry * step(ro, 0.35 + 0.65 * town) * blink * (exp(-length(rp) / (px * rm * 1.7)) + 0.1 * exp(-length(rp) / 2.6));
    let lm = 27.5 / FOCAL;
    let lx = (q.x * lm + way()) / 33.0;
    let here = step(rand(i32(floor(lx)), 481), 0.42 + 0.5 * town) * shine_;
    let lamp_ = vec2f((fract(lx) - 0.5) * 33.0, q.y * lm + EYE);
    let stand = max(abs(lamp_.x) - 0.07, max(lamp_.y - 4.3, -lamp_.y));
    col = mix(col, vec3f(0.02, 0.018, 0.03), cover(stand, px * lm + uniforms.more.x * 0.003) * here);
    let from_ = length(lamp_ - vec2f(0.0, 4.35));
    col += LAMP * here * (1.1 * cover(from_ - 0.2, 0.09) + 0.3 * exp(-from_ * 0.75) + 0.06 * exp(-from_ * 0.24));
    // Their pools of light on the ground.
    let pool = vec2f(lamp_.x / 4.6, (lamp_.y - 0.1) / 0.62);
    col += LAMP * vec3f(0.8, 0.75, 0.5) * here * 0.3 * exp(-dot(pool, pool)) * (0.6 + 0.6 * noise(vec2f(lamp_.x * 2.0, lamp_.y * 9.0)));
  }
  // Poles with wires on the other side of the path.
  let wm = 38.0 / FOCAL;
  let wx = (q.x * wm + way()) / 42.0;
  let wu = fract(wx) - 0.5;
  let wy = q.y * wm + EYE;
  let wood_ = vec3f(0.2, 0.14, 0.12) * light + 0.01;
  let pole = min(max(abs(wu) * 42.0 - 0.13, wy - 8.6), max(abs(wu) * 42.0 - 1.0, abs(wy - 7.9) - 0.09));
  col = mix(col, wood_, cover(pole, px * wm + uniforms.more.x * 0.004) * 0.9);
  for (var k = 0; k < 2; k++) {
    let hang = 7.95 - f32(k) * 0.5 - 3.6 * abs(wu) * (1.0 - abs(wu));
    col = mix(col, wood_, cover(abs(wy - hang) - 0.012, px * wm) * 0.45);
  }
  // A fence of posts and two rails, now and then with a gap.
  let gm = 15.5 / FOCAL;
  let gx_ = q.x * gm + way();
  let gy = q.y * gm + EYE - 0.1 * sin(gx_ / 6.0);
  let own_ = rand(i32(floor(gx_ / 2.6)), 470);
  let there = smoothstep(0.34, 0.4, noise(vec2f(gx_ / 44.0, 8.0)));
  let post_ = max(abs((fract(gx_ / 2.6) - 0.5) * 2.6 + 0.05 * (own_ - 0.5) * gy) - 0.085, gy - 1.25 - 0.14 * own_);
  let rail = abs(abs(gy - 0.78 - 0.02 * sin(gx_ * 2.0)) - 0.25) - 0.05;
  let plank = mix(vec3f(0.5, 0.38, 0.28) * light, vec3f(0.9, 0.93, 1.0) * light, snow * smoothstep(0.9, 1.3, gy));
  col = mix(col, plank * 0.8, cover(rail, px * gm) * there * 0.9);
  col = mix(col, plank, cover(post_, px * gm + uniforms.more.x * 0.0045) * there * 0.95);

  // The bank beside the rails runs past in a blur.
  let bm = 11.0 / FOCAL;
  let bx = q.x * bm + way();
  let bank = 0.5 + 1.5 * pow(noise(vec2f(bx / 5.5, 2.0)), 1.6) + 0.5 * noise(vec2f(bx / 1.3, 6.0));
  let by = q.y * bm + EYE;
  let grass = mix(mix(uniforms.grass.rgb, uniforms.leafB.rgb, 0.35) * (0.68 + 0.36 * noise(vec2f(bx / 1.1, by * 1.4))) * light, white * 0.85, snow * 0.75);
  col = mix(col, grass, cover(by - bank, 0.24));

  // A wire that sags from mast to mast, and the masts, softly.
  let mast = 48.0;
  let mm = 8.0 / FOCAL;
  let mx = q.x * mm + way();
  let mu = fract(mx / mast) - 0.5;
  let dark = mix(light * 0.18, uniforms.skyTop.rgb * 0.5, 0.5);
  let sag = 0.37 + 0.055 * (mu * mu * 4.0 - 1.0);
  col = mix(col, dark, cover(abs(q.y - sag) - 0.0008, px) * 0.55);
  col = mix(col, dark, cover((0.5 - abs(mu)) * mast - 0.1, 0.1 + uniforms.more.x * 0.011) * 0.5);
  return col;
}

// A small station: a platform with lamps, a roof and some who wait.
fn station(q: vec2f, under: vec3f, px: f32) -> vec3f {
  let from_ = uniforms.places.z;
  let until = uniforms.places.w;
  if (from_ > 60.0 || until < -60.0) {
    return under;
  }
  var col = under;
  let t = uniforms.now.x;
  let light = uniforms.landLight.rgb;
  let lamps = smoothstep(0.1, 0.6, 1.0 - dot(light, vec3f(0.4)));
  let deck = -1.75;
  // The back: posts, a fence and the roof.
  let m = 11.5 / FOCAL;
  let x = q.x * m - from_;
  let y = q.y * m;
  let long = until - from_;
  let ends = max(-x, x - long);
  let blur = px * m + uniforms.more.x * 0.007;
  if (ends < 3.0) {
    let inside = cover(ends, 0.3);
    let u = fract(x / 9.0) - 0.5;
    let post = min(abs(u) * 9.0 - 0.1, line(vec2f(abs(u) * 9.0, y), vec2f(0.0, 1.9), vec2f(1.1, 2.75)) - 0.055);
    let wood = vec3f(0.3, 0.17, 0.11) * light + LAMP * lamps * 0.12 * exp(-abs(y - 1.9) * 0.6);
    // A fence with the light of the lamps on it.
    let slat = 0.72 + 0.28 * smoothstep(0.1, 0.24, abs(fract(x / 0.42) - 0.5));
    let pool = exp(-pow(u * 9.0 / 2.3, 2.0));
    let fence = vec3f(0.5, 0.36, 0.25) * slat * (light * 0.85 + LAMP * lamps * (0.14 + 0.72 * pool * exp(-abs(y - 1.2) * 0.5)));
    col = mix(col, fence, cover(max(abs(y + 0.62) - 1.12, -y + deck), blur) * inside);
    col = mix(col, wood, cover(max(post, max(y - 2.8, deck - y)), blur) * inside);
    // The sign with the name, and a bench now and then.
    let su = vec2f((fract(x / 27.0) - 0.5) * 27.0 - 4.0, y - 0.35);
    let sign_ = box(su, vec2f(1.25, 0.36));
    let ink = min(abs(su.y - 0.08) - 0.055 - 0.05 * step(0.5, fract(su.x * 2.4)), abs(su.y + 0.2) - 0.03);
    col = mix(col, mix(vec3f(0.93, 0.92, 0.86), vec3f(0.14, 0.2, 0.36), cover(max(ink, abs(su.x) - 0.85), blur)) * (light + LAMP * lamps * 0.75), cover(sign_, blur) * inside);
    // Someone waits, and looks along the train.
    let pid = i32(floor(x / 6.1));
    if (rand(pid, 610) < 0.5) {
      let at = vec2f(x - (f32(pid) + 0.3 + 0.4 * rand(pid, 611)) * 6.1, y - deck);
      let tall = 0.92 + 0.14 * rand(pid, 612);
      let g = at / tall;
      var who = oval(g - vec2f(0.0, 0.92), vec2f(0.24, 0.56));
      who = soft(who, box(g - vec2f(0.0, 0.42), vec2f(0.15, 0.42)) - 0.02, 0.1);
      who = min(who, length(g - vec2f(0.02 * sin(t * 0.5 + f32(pid)), 1.58)) - 0.125);
      let coat = mix(vec3f(0.22, 0.2, 0.3), mix(uniforms.cloth.rgb * 0.5, vec3f(0.42, 0.28, 0.18), rand(pid, 613)), rand(pid, 614));
      let rim = smoothstep(-0.09, 0.0, who);
      col = mix(col, coat * (light * 0.75 + LAMP * lamps * (0.18 + 0.5 * rim * pool)), cover(who, blur) * inside);
    }
    // The lamp under the roof.
    let bulb = length(vec2f(u * 9.0, y - 2.2));
    col = mix(col, vec3f(1.0, 0.88, 0.66), cover(bulb - 0.13, blur) * lamps * inside);
    col += LAMP * lamps * inside * (0.32 * exp(-bulb * 1.3) + 0.1 * exp(-bulb * 0.45));
    let eave = max(abs(y - 2.95 - 0.03 * sin(x * 11.0)) - 0.24, ends - 0.6);
    col = mix(col, mix(vec3f(0.3, 0.14, 0.11), vec3f(0.92, 0.95, 1.0), uniforms.more.y * smoothstep(2.95, 3.1, y)) * light + LAMP * lamps * 0.1 * (1.0 - smoothstep(2.7, 3.0, y)), cover(eave, blur));
  }
  // The platform comes up to the window.
  if (q.y < 0.0) {
    let depth = -deck * FOCAL / max(-q.y, 0.001);
    let px_ = q.x * depth / FOCAL - from_;
    let end_ = max(-px_, px_ - long);
    if (depth < 11.6 && depth > 3.4) {
      let tile = 0.9 + 0.1 * smoothstep(0.0, 0.06, abs(fract(px_ / 1.5) - 0.5));
      let mark = cover(abs(depth - 4.6) - 0.16, 0.05);
      let pool = exp(-pow((fract(px_ / 9.0) - 0.5) * 9.0 / 2.6, 2.0) - pow((depth - 9.5) / 4.0, 2.0));
      let stone = mix(mix(vec3f(0.5, 0.48, 0.47), vec3f(0.9, 0.93, 1.0), uniforms.more.y * smoothstep(5.0, 8.0, depth) * 0.8), vec3f(0.95, 0.78, 0.25), mark * 0.8) * tile;
      col = mix(col, stone * (light * 0.85 + LAMP * lamps * (0.08 + 0.62 * pool)), cover(end_, 0.25));
    } else if (depth <= 3.4) {
      col = mix(col, vec3f(0.12, 0.11, 0.12) * light, cover(end_, 0.25));
    }
  }
  return col;
}

fn tunnel(q: vec2f, under: vec3f) -> vec3f {
  let m = 4.6 / FOCAL;
  let x = q.x * m;
  let from_ = x - uniforms.places.x;
  let until = uniforms.places.y - x;
  let inside = min(from_, until);
  if (inside < -2.0) {
    return under;
  }
  let run = x + way();
  let y = q.y * m;
  let stone = 0.5 + 0.5 * noise(vec2f(run / 2.2, y * 1.3));
  var wall = vec3f(0.032, 0.029, 0.034) * (0.6 + 0.8 * stone);
  // Lamps glide by, long and soft from the speed.
  let l = vec2f((fract(run / 16.0) - 0.5) * 16.0, y - 1.15);
  wall += LAMP * (0.55 * exp(-pow(l.x / 0.75, 2.0) - pow(l.y / 0.1, 2.0)) + 0.13 * exp(-pow(l.x / 2.6, 2.0) - pow(l.y / 1.1, 2.0)));
  let portal = vec3f(0.34, 0.31, 0.3) * uniforms.landLight.rgb * (0.7 + 0.5 * stone);
  wall = mix(portal, wall, smoothstep(0.7, 1.3, inside));
  return mix(under, wall, smoothstep(-0.5, 0.5, inside));
}

// Drops on the glass: where they bend the view, and how bright they are.
fn drops(p: vec2f, much: f32) -> vec3f {
  let t = uniforms.now.x;
  var bend = vec2f(0.0);
  var shine = 0.0;
  // Small ones that stay a while.
  let g = p * 34.0;
  let c = floor(g);
  let h = rand(i32(c.x), i32(c.y) + 400);
  let phase = fract(t * 0.028 + h * 7.0);
  let r = 0.27 * h * smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.7, 1.0, phase)) * step(1.0 - much * 0.75, fract(h * 13.0));
  let f = fract(g) - 0.5 - 0.35 * vec2f(fract(h * 31.0) - 0.5, fract(h * 57.0) - 0.5);
  let d = length(f * vec2f(1.0, 0.86));
  if (r > 0.02 && d < r) {
    bend += f / r * 0.028;
    shine += smoothstep(0.35, 1.0, d / r) * 0.1 * smoothstep(-0.2, 0.6, f.y / r) + 0.12 * (1.0 - smoothstep(0.0, 0.3, distance(f / r, vec2f(-0.35, 0.4))));
  }
  // Runners go slantwise with the wind, and leave a trace.
  for (var i = 0; i < 2; i++) {
    let k = f32(i);
    let q = turn(p, 0.5 + 0.07 * k);
    let lane = 15.0 + 9.0 * k;
    let row = floor(q.y * lane);
    let own = rand(i32(row) + i * 77, 500);
    let run = q.x * 1.7 + t * (0.07 + 0.09 * own) + own * 9.0 + 0.05 * sin(q.x * 17.0 + own * 30.0);
    let id = floor(run);
    let on = step(1.0 - much * 0.62, rand(i32(id) * 3 + i, i32(row)));
    if (on < 0.5) {
      continue;
    }
    let v = (fract(q.y * lane) - 0.5) + 0.16 * sin(q.x * 23.0 + own * 40.0);
    let u = fract(run);
    let head = vec2f((u - 0.16) / 1.7 * lane, v);
    let hd = length(head) / 0.21;
    if (hd < 1.0) {
      bend += turn(head / 0.21, -0.5) * 0.034;
      shine += smoothstep(0.4, 1.0, hd) * 0.09 + 0.1 * (1.0 - smoothstep(0.0, 0.35, distance(head / 0.21, vec2f(-0.3, 0.4))));
    }
    let trace = step(0.16, u) * (1.0 - smoothstep(0.16, 0.75, u)) * (1.0 - smoothstep(0.05, 0.14, abs(v)));
    bend.y += trace * v * 0.07;
    shine += trace * 0.022;
  }
  return vec3f(bend, shine);
}

fn outside(q_: vec2f, px: f32) -> vec3f {
  var q = q_;
  let t = uniforms.now.x;
  let in_tunnel = step(uniforms.places.x, -4.0) * step(4.0, uniforms.places.y);
  if (in_tunnel > 0.5) {
    return tunnel(q, vec3f(0.0));
  }
  var col = vec3f(0.0);
  if (q.y > -0.002) {
    col = sky(q, px);
  }
  col = land(q, col, px);
  col = station(q, col, px);
  // Snow and rain in the air, slantwise from the ride.
  let air = uniforms.landLight.w;
  if (air > 0.01) {
    for (var i = 0; i < 3; i++) {
      let k = f32(i);
      let grid = 8.0 + 7.0 * k;
      var s = turn(q, 0.32) * grid;
      s.x += t * (3.4 - 0.6 * k) * uniforms.more.x / 24.0;
      s.y += t * 0.9 + sin(s.x * 0.6 + k) * 0.25;
      let c = floor(s);
      let h = rand(i32(c.x) + i * 31, i32(c.y));
      let f = fract(s) - 0.25 - 0.5 * vec2f(h, fract(h * 9.0));
      col += (uniforms.landLight.rgb * 0.7 + 0.12) * air * step(h, 0.45) * exp(-dot(f * vec2f(0.55, 1.0), f * vec2f(0.55, 1.0)) * (330.0 - 80.0 * k)) * 0.6;
    }
  }
  if (rain() > 0.01) {
    let s = turn(q, 0.42) * vec2f(5.0, 74.0) + vec2f(t * 7.0, 0.0);
    let h = rand(i32(floor(s.x)), i32(floor(s.y)));
    let f = fract(s) - 0.5;
    col += haze() * rain() * step(0.6, h) * (1.0 - smoothstep(0.05, 0.45, abs(f.x))) * (1.0 - smoothstep(0.1, 0.5, abs(f.y))) * 0.09;
  }
  return tunnel(q, col);
}

// ---- Inside ----

fn wood(p: vec2f, along: vec2f) -> vec3f {
  let g = noise(p * along * 26.0) * 0.55 + noise(p * along * 70.0 + 9.0) * 0.45;
  return mix(vec3f(0.24, 0.105, 0.052), vec3f(0.4, 0.195, 0.095), g);
}

fn shade(uv: vec2f) -> vec4f {
  let aspect = nsh.size.x / max(nsh.size.y, 1.0);
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  let t = uniforms.now.x;
  let rides = uniforms.now.w * uniforms.more.x / 24.0;
  // The carriage rocks, hardly to be seen.
  let rock = rides * vec2f(0.0011 * sin(t * 1.9) + 0.0006 * sin(t * 4.3), 0.0013 * sin(t * 2.6 + 1.0) + 0.0007 * sin(t * 6.1));
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y) + rock;
  let s = clamp(aspect * 0.72, 0.42, 1.0);
  // From the left edge, with the sill where it is for every size.
  let i = vec2f((p.x + aspect * 0.5) / s, (p.y + 0.22) / s - 0.22);
  let ipx = px / s;

  let dusk = smoothstep(0.12, 0.72, 1.0 - dot(uniforms.landLight.rgb, vec3f(0.4)));
  let in_tunnel = (1.0 - smoothstep(-3.0, 2.0, max(uniforms.places.x, -uniforms.places.y)));
  let lamp_on = mix(0.42, 1.0, max(dusk, in_tunnel)) * (0.96 + 0.05 * uniforms.sound.z + 0.012 * sin(t * 7.0));
  let day = mix(uniforms.skyLow.rgb, uniforms.skyMid.rgb, 0.5) * (1.0 - 0.94 * in_tunnel);

  // The lamp hangs from an arm and swings with the ride.
  let hook = vec2f(0.152, 0.4);
  let swing = rides * (0.028 * sin(t * 2.1) + 0.014 * sin(t * 3.7 + 1.0));
  let lp = turn(i - hook, -swing) + vec2f(0.0, 0.125);
  let bulb = hook + turn(vec2f(0.0, -0.15), swing);

  // The wall of dark wood in panels.
  var col = wood(i, vec2f(3.0, 0.35)) * 0.62;
  let panel = abs(fract(i.x / 0.17 + 0.12) - 0.5) * 0.17;
  col *= 0.62 + 0.38 * smoothstep(0.0, 0.006, 0.085 - panel) ;
  let from_lamp = distance(i, bulb);
  let glow = LAMP * lamp_on * (0.9 * exp(-from_lamp * 4.6) + 0.42 * exp(-from_lamp * 1.45));
  col = col * (glow * 2.3 + day * 0.42 + 0.05);

  // The window.
  let left = -aspect * 0.5 + 0.3 * s;
  let right = aspect * 0.5 - 0.075 * s;
  let top = 0.445;
  let bottom = -0.2;
  let mid = vec2f((left + right) * 0.5, (top + bottom) * 0.5);
  let half = vec2f((right - left) * 0.5, (top - bottom) * 0.5);
  let w = box(p - mid, half - 0.06) - 0.06;
  // Its frame: wide wood with a bright edge, then dark rubber.
  if (w < 0.05 && w > -0.001) {
    let g = vec2f(box(p + vec2f(0.004, 0.0) - mid, half - 0.06), box(p + vec2f(0.0, 0.004) - mid, half - 0.06)) - (w + 0.06);
    let n = normalize(g + vec2f(0.00001));
    let round_ = sin(clamp(w / 0.042, 0.0, 1.0) * 3.14159);
    var frame = wood(i.yx, vec2f(1.0, 1.0)) * (0.3 + 0.5 * round_);
    let toward = normalize(vec2f((bulb.x) * s - aspect * 0.5, (bulb.y + 0.22) * s - 0.22) - p);
    frame *= glow * (1.6 + 2.2 * max(dot(n, toward), 0.0) * round_) + day * (0.24 + 0.55 * (1.0 - smoothstep(0.0, 0.02, w))) + 0.05;
    col = mix(col, frame, cover(w - 0.042, px));
    col = mix(col, vec3f(0.018, 0.016, 0.018) + day * 0.05 * (1.0 - smoothstep(0.0, 0.009, w)), cover(w - 0.009, px));
  }
  if (w < 0.0) {
    var q = vec2f(p.x - mid.x * 0.35, p.y - 0.055) - rock * 2.5;
    let wet = rain() * (1.0 - in_tunnel * 0.6);
    var glass = vec3f(0.0);
    if (wet > 0.02) {
      glass = drops(p, wet);
      q += glass.xy;
    }
    var view = outside(q, px);
    view += glass.z * (day * 0.9 + LAMP * lamp_on * 0.25);
    // Warm breath and cold glass: it mists over at the edges.
    let cold = max(falling() * 0.7, uniforms.more.y * 0.6) + 0.12;
    let fog = cold * smoothstep(-0.12, 0.0, w + 0.05 * noise(p * 9.0)) * 0.55;
    view = mix(view, day * 0.62 + LAMP * lamp_on * 0.05, fog);
    // What is inside shows in the glass when it is dark outside.
    let mirror = max(smoothstep(0.55, 1.0, dusk) * 0.62, in_tunnel);
    if (mirror > 0.02) {
      let r = vec2f((i.x - 0.3) / 0.8, i.y / 0.86 + 0.012);
      let rl = turn(r - hook, -swing) + vec2f(0.0, 0.125);
      let cone = max(abs(rl.x) - mix(0.056, 0.02, clamp((rl.y + 0.035) / 0.07, 0.0, 1.0)), abs(rl.y) - 0.035);
      view += LAMP * lamp_on * mirror * (cover(cone, 0.006) * 0.26 + 0.07 * exp(-length(rl) * 9.0));
    }
    // A slanting sheen on the pane.
    let sheen = (1.0 - smoothstep(0.0, 0.03, abs(p.x * 0.8 - p.y * 0.55 - 0.23) - 0.045)) + 0.6 * (1.0 - smoothstep(0.0, 0.02, abs(p.x * 0.8 - p.y * 0.55 - 0.35) - 0.012));
    view += (day * 0.035 + 0.004) * sheen;
    view *= 0.72 + 0.28 * (1.0 - smoothstep(-0.035, 0.0, w));
    col = mix(col, view, cover(w, px));
  }

  // A curtain at the right, drawn aside. It moves a little with the ride.
  let edge_x = aspect * 0.5 - 0.105 * s + 0.012 * s * sin(p.y * 5.0 + 0.6) + rides * 0.0025 * sin(t * 1.6 + p.y * 4.0);
  let cloth = edge_x - p.x - 0.03 * s * (1.0 - smoothstep(-0.35, 0.1, p.y));
  if (cloth < 0.01 && p.y > -0.235) {
    let u = (p.x - edge_x) / s;
    let fold = sin(u * 230.0 + 2.2 * sin(p.y * 3.0) + rides * 0.25 * sin(t * 1.3));
    let base = mix(uniforms.cloth.rgb, vec3f(0.55, 0.16, 0.1), 0.62);
    var drape = base * (0.35 + 0.3 * fold) * (glow * 1.5 + day * (0.42 + 0.25 * fold) + 0.05);
    drape += base * day * 0.22 * (1.0 - smoothstep(0.0, 0.02, abs(cloth)));
    col = mix(col, drape, cover(cloth, px * 1.3));
  }

  // The sill, and below it the wood of the wall.
  let sill = -0.232;
  if (p.y < sill + 0.012) {
    let depth = (sill + 0.012 - p.y);
    var board = wood(vec2f(i.x, i.y * 3.0), vec2f(0.35, 3.0));
    let on_top = 1.0 - smoothstep(0.05 * s, 0.054 * s, depth);
    let near = exp(-abs(i.x - 0.45) * 1.1);
    board *= mix(glow * 1.3 + 0.03 + day * 0.05, glow * 1.9 + day * 0.62 + 0.04 + LAMP * lamp_on * 0.16 * near, on_top);
    board += (day * 0.14 + LAMP * lamp_on * 0.05) * exp(-pow((depth - 0.052 * s) / (0.004 * s), 2.0));
    board *= 1.0 - 0.6 * smoothstep(0.052 * s, 0.07 * s, depth) * (1.0 - smoothstep(0.075 * s, 0.13 * s, depth));
    // Panels below, each with a bevel that takes the light.
    let field_ = vec2f((fract(i.x / 0.34 + 0.1) - 0.5) * 0.34, depth / s - 0.215);
    let bevel = box(field_, vec2f(0.135, 0.105));
    board *= 1.0 + (1.0 - on_top) * (0.5 * exp(-pow((bevel - 0.004) / 0.004, 2.0)) - 0.4 * exp(-pow((bevel + 0.006) / 0.005, 2.0)));
    board *= 1.0 + 0.9 * (1.0 - on_top);
    col = mix(col, board, cover(-depth, px));
  }

  // A cup with a saucer, and its steam before the window.
  let cup_at = vec2f(0.735, -0.226);
  let c = i - cup_at;
  if (abs(c.x) < 0.14 && c.y > -0.05 && c.y < 0.32) {
    let porcelain = (glow * 2.0 + day * 0.62 + 0.05) * vec3f(0.95, 0.91, 0.86);
    col *= 1.0 - 0.45 * exp(-dot(c * vec2f(13.0, 46.0) + vec2f(-0.2, 0.75), c * vec2f(13.0, 46.0) + vec2f(-0.2, 0.75)));
    col = mix(col, porcelain * (0.62 + 0.38 * smoothstep(-0.004, 0.004, c.y + 0.002)), cover(oval(c + vec2f(0.0, 0.0), vec2f(0.066, 0.0105)), ipx));
    let v = clamp((c.y - 0.003) / 0.052, 0.0, 1.0);
    let bowl = max(abs(c.x) - mix(0.022, 0.0415, pow(v, 0.5)), max(0.002 - c.y, c.y - 0.055));
    let grip = abs(length((c - vec2f(0.045, 0.031)) * vec2f(1.0, 1.1)) - 0.0155) - 0.0036;
    let body = 0.5 - 0.42 * c.x / 0.04;
    let light = mix(glow * 2.5, day * 1.1, clamp(0.5 + c.x / 0.07, 0.0, 1.0)) + 0.05;
    col = mix(col, vec3f(0.95, 0.91, 0.86) * light * 0.8, cover(max(grip, 0.03 - c.x), ipx));
    let band = cover(abs(c.y - 0.04) - 0.0035, ipx);
    col = mix(col, mix(vec3f(0.95, 0.91, 0.86), uniforms.cloth.rgb, band * 0.75) * light * (0.62 + 0.42 * body), cover(bowl, ipx));
    let rim = oval(c - vec2f(0.0, 0.055), vec2f(0.0415, 0.0068));
    col = mix(col, porcelain, cover(rim, ipx));
    col = mix(col, vec3f(0.15, 0.07, 0.035) * (light + 0.2), cover(oval(c - vec2f(0.0, 0.0545), vec2f(0.036, 0.0048)), ipx));
    let high = c.y - 0.055;
    if (high > 0.0) {
      let drift = 0.013 * sin(high * 24.0 - t * 0.9) * smoothstep(0.0, 0.12, high) + 0.02 * (noise(vec2f(high * 9.0 - t * 0.45, t * 0.12)) - 0.5);
      let a = exp(-pow((c.x - drift + 0.008) / (0.0045 + high * 0.035), 2.0)) + 0.7 * exp(-pow((c.x - drift * 1.9 - 0.006) / (0.004 + high * 0.028), 2.0));
      let wisp = a * noise(vec2f(c.x * 34.0, high * 15.0 - t * 0.6)) * smoothstep(0.0, 0.025, high) * (1.0 - smoothstep(0.08, 0.25, high));
      col += (day * 0.3 + LAMP * lamp_on * 0.16 + 0.03) * wisp * 0.8;
    }
  }

  // The seat of red leather, with a brass nail here and there.
  let seat = i - vec2f(0.02, -0.2);
  let back = box(turn(seat, 0.09), vec2f(0.125, 0.335)) - 0.035;
  let bench = box(i - vec2f(0.2, -0.62), vec2f(0.52, 0.13)) - 0.05;
  let sd = min(back, bench);
  if (sd < 0.01) {
    let tuft = turn(seat, 0.09) / vec2f(0.105, 0.135) + vec2f(0.5, 0.0);
    let f = fract(tuft) - 0.5;
    let bulge = 1.0 - 0.62 * exp(-dot(f, f) * 60.0) - 0.16 * smoothstep(0.38, 0.5, max(abs(f.x), abs(f.y)));
    let round_ = clamp(-sd / 0.05, 0.0, 1.0);
    let leather = vec3f(0.42, 0.085, 0.05) * (0.8 + 0.24 * noise(i * 95.0));
    var red = leather * bulge * (0.34 + 0.66 * sqrt(round_)) * (glow * 2.1 + day * 0.38 + 0.05);
    red += glow * 0.16 * exp(-pow((sd + 0.026) / 0.013, 2.0)) * smoothstep(-0.2, 0.15, i.y);
    col = mix(col, red, cover(sd, ipx * 1.2));
  }

  // The shadow of the traveller, who is drawn over this picture.
  let sits = min(oval(i - vec2f(0.24, -0.02), vec2f(0.13, 0.2)), oval(i - vec2f(0.3, -0.4), vec2f(0.32, 0.2)));
  col *= 1.0 - 0.5 * exp(-max(sits, 0.0) * 22.0) * (1.0 - smoothstep(0.28, 0.34, i.x) * step(-0.232, i.y));

  // The lamp itself: an arm of brass, a shade of amber glass and its light.
  let arm = min(line(i, vec2f(0.06, 0.425), vec2f(0.1, 0.44)) - 0.0045, min(line(i, vec2f(0.1, 0.44), hook) - 0.0045, length(i - vec2f(0.055, 0.425)) - 0.021));
  let brass = vec3f(0.42, 0.27, 0.12) * (glow * 1.6 + day * 0.35 + 0.08);
  col = mix(col, brass, cover(arm, ipx));
  let v = clamp((lp.y + 0.036) / 0.072, 0.0, 1.0);
  let stem = max(abs(lp.x) - 0.0028, max(0.036 - lp.y, lp.y - 0.125));
  col = mix(col, brass, cover(min(stem, max(abs(lp.x) - 0.012, abs(lp.y - 0.043) - 0.011)), ipx));
  let cone = max(abs(lp.x) - mix(0.062, 0.021, v), abs(lp.y) - 0.036);
  let hot = exp(-dot(lp * vec2f(26.0, 21.0) + vec2f(0.0, 0.25), lp * vec2f(26.0, 21.0) + vec2f(0.0, 0.25)));
  let amber = mix(vec3f(0.95, 0.42, 0.09), vec3f(1.0, 0.86, 0.55), hot) * (0.5 + 0.75 * hot) * mix(0.62, 1.0, lamp_on) * (1.0 - 0.12 * smoothstep(0.4, 0.5, abs(fract(lp.x / mix(0.03, 0.011, v)) - 0.5)));
  col = mix(col, amber, cover(cone, ipx));
  col += LAMP * lamp_on * (0.2 * exp(-length(lp) * 11.0) + 0.05 * exp(-length(lp) * 3.4));

  // Dust in the light, slowly.
  for (var n = 0; n < 7; n++) {
    let h = rand(n, 900);
    let at = vec2f(0.1 + 0.32 * rand(n, 901) + 0.03 * sin(t * (0.11 + 0.1 * h) + h * 40.0), 0.33 - 0.3 * fract(h * 3.0 + t * (0.006 + 0.008 * h)));
    col += LAMP * lamp_on * 0.16 * exp(-distance(i, at) / (ipx * 1.3)) * exp(-distance(at, bulb) * 4.0);
  }

  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.55;
  // Highlights bend softly before they are white.
  let knee = vec3f(0.72);
  col = select(col, knee + 0.28 * (1.0 - exp(-(col - knee) / 0.28)), col > knee);
  col += (rand(i32(uv.x * nsh.size.x * nsh.scale), i32(uv.y * nsh.size.y * nsh.scale)) - 0.5) / 255.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;
