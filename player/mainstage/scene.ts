/**
 * In the crowd before the main stage at night. The same picture is drawn twice:
 * once for the whole box, and once more only where the screens are, because just
 * that part can read the real cover. So light, haze and hands lie before it.
 */
const picture = /* wgsl */ `
struct Uniforms {
  box: vec4f,
  view: vec4f,
  beams: array<vec4f, 14>,
  bands: array<vec4f, 8>,
  now: vec4f,
  sound: vec4f,
  crowd: vec4f,
  drop: vec4f,
  laser: vec4f,
  one: vec4f,
  two: vec4f,
  three: vec4f,
};

const FLOOR = -0.13;
const SCREEN = vec4f(0.0, 0.125, 0.185, 0.185);
const SIDE = vec4f(0.665, 0.09, 0.078, 0.105);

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
fn limb(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let d = b - a;
  let u = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0.0, 1.0);
  return length(p - a - d * u) - mix(ra, rb, u);
}
fn plate(p: vec2f, half: vec2f) -> f32 {
  let d = abs(p) - half;
  return max(d.x, d.y);
}
fn hue(i: i32) -> vec3f {
  let k = i % 3;
  return select(select(uniforms.three.rgb, uniforms.two.rgb, k == 1), uniforms.one.rgb, k == 0);
}
fn band(x: f32) -> f32 {
  let i = clamp(i32(x * 32.0), 0, 31);
  return uniforms.bands[i / 4][i % 4];
}
// The width of the whole box for each height. A part of it cannot know that by itself.
fn shape() -> f32 {
  return select(nsh.size.x / max(nsh.size.y, 1.0), uniforms.view.x, uniforms.view.x > 0.0);
}
// All light of the stage taken together, for what it falls on.
fn wash() -> vec3f {
  return (uniforms.one.rgb * 0.5 + uniforms.two.rgb * 0.32 + uniforms.three.rgb * 0.18) * (0.32 + 0.9 * uniforms.sound.w + 0.5 * uniforms.now.w)
    + vec3f(1.0, 0.55, 0.22) * uniforms.drop.z * 1.3 + vec3f(1.0, 0.96, 0.9) * uniforms.drop.x;
}

// A wall of small lamps shows this. Behind the lamps it is black.
fn lamps(p: vec2f, count: f32, px: f32) -> f32 {
  let f = fract(p * count) - 0.5;
  let seen = clamp(1.4 - px * count * 2.2, 0.0, 1.0);
  return mix(0.62, 1.5 * exp(-dot(f, f) * 7.0), seen);
}

// The pictures that move on the walls beside the cover.
fn wall(q: vec2f, side: f32) -> vec3f {
  let t = uniforms.now.x;
  let mood = uniforms.crowd.w;
  let x = q.x;
  let y = q.y;
  let level = band(clamp(x, 0.0, 0.999));
  let bars = smoothstep(0.03, 0.0, y - level * 0.95) * step(0.14, fract(x * 16.0));
  let wave = 0.5 + 0.5 * sin(x * 9.0 - t * 1.7 + 3.0 * sin(y * 4.0 + t * 0.6) + 5.0 * noise(vec2f(x * 2.0, t * 0.3)));
  let rings = smoothstep(0.7, 1.0, sin((length(q - vec2f(-0.25, 0.5)) * 16.0 - t * 3.0)));
  let c1 = mix(uniforms.one.rgb, uniforms.two.rgb, y) * bars;
  let c2 = mix(uniforms.two.rgb, uniforms.three.rgb, wave) * wave * wave;
  let c3 = mix(uniforms.one.rgb, uniforms.three.rgb, x) * rings;
  let a = clamp(1.0 - abs(mood - 0.0), 0.0, 1.0) + clamp(1.0 - abs(mood - 3.0), 0.0, 1.0);
  let b = clamp(1.0 - abs(mood - 1.0), 0.0, 1.0);
  let c = clamp(1.0 - abs(mood - 2.0), 0.0, 1.0);
  return (c1 * a + c2 * b + c3 * c) * (0.4 + 0.5 * uniforms.sound.w + 0.3 * uniforms.now.w);
}

// The cover on a screen. With the beat it comes a little nearer.
fn shown(q: vec2f, zoom: f32) -> vec3f {
  let beat = uniforms.sound.w;
  let near = 1.0 - (0.035 * beat + zoom);
  var at = (q - 0.5) * near + 0.5;
  // In a build-up the picture tears in stripes.
  let tear = uniforms.drop.w * uniforms.drop.w * 0.05;
  at.x += tear * (noise(vec2f(floor(at.y * 26.0), floor(uniforms.now.x * 11.0))) - 0.5);
  return art(clamp(at, vec2f(0.003), vec2f(0.997)));
}

fn stage(p: vec2f, px: f32) -> vec3f {
  let t = uniforms.now.x;
  let light = wash();
  // Night above the field.
  let up = clamp((p.y - FLOOR) / 0.63, 0.0, 1.0);
  var col = mix(vec3f(0.028, 0.026, 0.06), vec3f(0.004, 0.006, 0.02), up);
  let s = p * 60.0;
  let c = vec2i(floor(s));
  let h = rand(c.x, c.y);
  if (h > 0.86 && p.y > 0.0) {
    let d = length(s - vec2f(c) - 0.2 - 0.6 * vec2f(rand(c.y, c.x), fract(h * 91.0))) / 60.0;
    col += vec3f(0.6, 0.7, 0.9) * exp(-d * d / 7e-7) * (h - 0.8) * 2.0;
  }
  // Trees far behind.
  col = mix(col, vec3f(0.006, 0.008, 0.016) + light * 0.012, cover(p.y - FLOOR - 0.05 - 0.05 * cloud(vec2f(p.x * 7.0, 1.0)), px + 0.003));
  let a = abs(p.x);
  let steel = vec3f(0.012, 0.013, 0.02) + light * 0.03;
  // The roof is a flat bow of steel on two towers.
  let bow = 0.372 - 0.1 * p.x * p.x;
  let inside = max(a - 0.79, p.y - bow);
  col = mix(col, vec3f(0.006, 0.006, 0.012) + light * (0.03 + 0.04 * cloud(p * 5.0 + vec2f(t * 0.06, 0.0))), cover(max(inside, FLOOR - p.y), px));
  // The walls of lamps left and right of the big screen, in three leaves.
  for (var k = 0; k < 2; k++) {
    let from_x = 0.205 + 0.185 * f32(k);
    let half = vec2f(0.0865, 0.165 - 0.03 * f32(k));
    let mid = vec2f(from_x + half.x, 0.115 - 0.012 * f32(k));
    let q = vec2f(a, p.y) - mid;
    let d = plate(vec2f(q.x, q.y + 0.12 * q.x * (1.0 + f32(k))), half);
    let at = q / half * 0.5 + 0.5;
    let shine = wall(vec2f((at.x + f32(k)) * 0.5, at.y), sign(p.x)) * lamps(p, 175.0, px);
    col = mix(col, shine + vec3f(0.004), cover(d, px));
    col = mix(col, steel * 1.5, cover(abs(d - 0.004) - 0.0022, px));
  }
  // The big screen, and two smaller ones outside for those far behind.
  let main_ = p - SCREEN.xy;
  let d1 = plate(main_, SCREEN.zw);
  let side = vec2f(a - SIDE.x, p.y - SIDE.y);
  let d2 = plate(side, SIDE.zw);
  let glow = 0.62 + 0.3 * uniforms.sound.w + 0.18 * uniforms.now.w;
  if (d1 < px) {
    let q = vec2f(main_.x, -main_.y) / SCREEN.zw * 0.5 + 0.5;
    col = mix(col, shown(q, 0.0) * glow * 1.25 * lamps(p, 230.0, px), cover(d1, px));
  }
  if (d2 < px) {
    let q = vec2f(p.x - sign(p.x) * SIDE.x, -side.y) / vec2f(SIDE.w) * 0.5 + 0.5;
    col = mix(col, shown(q, 0.12) * glow * lamps(p, 260.0, px), cover(d2, px));
  }
  col = mix(col, steel * 1.6, max(cover(abs(d1 - 0.0045) - 0.003, px), cover(abs(d2 - 0.0035) - 0.0024, px)));
  // Steel: the bow, the towers and their struts.
  let lattice = min(abs(fract((p.x + p.y) * 21.0) - 0.5), abs(fract((p.x - p.y) * 21.0) - 0.5));
  let beam_ = max(abs(p.y - bow + 0.014) - 0.014, a - 0.79);
  let post = max(abs(a - 0.775) - 0.014, max(FLOOR - p.y, p.y - bow));
  let frame = min(beam_, post);
  let rods = min(abs(frame) - 0.0016, max(frame, lattice / 21.0 - 0.0014));
  col = mix(col, vec3f(0.03, 0.03, 0.04) + light * 0.15, cover(rods, px));
  // Hanging rows of loudspeakers.
  let hang = vec2f(a - 0.592 - 0.06 * (0.3 - p.y) * (0.3 - p.y) * 2.0, p.y);
  let box = max(abs(hang.x) - 0.017, abs(hang.y - 0.225) - 0.1);
  let gap = step(0.16, fract(hang.y * 48.0));
  col = mix(col, (vec3f(0.01, 0.01, 0.014) + light * 0.05) * gap, cover(box, px));
  // The booth, and who plays behind it.
  let dj = vec2f(p.x, p.y - FLOOR - 0.045);
  let nod = 0.004 * uniforms.sound.w;
  let raise = smoothstep(0.2, 0.9, max(uniforms.drop.z, uniforms.drop.w));
  var man = length((dj - vec2f(0.0, 0.072 - nod)) * vec2f(1.12, 1.0)) - 0.0135;
  man = min(man, limb(dj, vec2f(0.0, 0.045), vec2f(0.0, 0.0), 0.021, 0.019));
  let elbow = mix(vec2f(0.036, 0.022), vec2f(0.034, 0.076), raise);
  let hand = mix(vec2f(0.02, 0.012), vec2f(0.03 + 0.006 * sin(t * 5.0), 0.114), raise);
  man = min(man, min(limb(dj, vec2f(0.017, 0.046), elbow, 0.0075, 0.006), limb(dj, elbow, hand, 0.006, 0.0045)));
  man = min(man, min(limb(dj, vec2f(-0.017, 0.046), vec2f(-0.036, 0.022), 0.0075, 0.006), limb(dj, vec2f(-0.036, 0.022), vec2f(-0.02, 0.012), 0.006, 0.0045)));
  let phones = abs(length(dj - vec2f(0.0, 0.074 - nod)) - 0.0152) - 0.0018;
  man = min(man, select(1.0, phones, dj.y > 0.07));
  col = mix(col, vec3f(0.004, 0.004, 0.008) + light * 0.25 * smoothstep(-0.006, 0.0, man), cover(man, px));
  let booth = plate(p - vec2f(0.0, FLOOR + 0.022), vec2f(0.105, 0.03));
  let front = wall(vec2f(abs(p.x) / 0.105, clamp((p.y - FLOOR + 0.01) / 0.06, 0.0, 1.0)), 1.0) * 1.2 + uniforms.one.rgb * 0.1;
  col = mix(col, front * lamps(p, 260.0, px), cover(booth, px));
  // Flames shoot up along the edge at the drop.
  let fire = uniforms.drop.z;
  if (fire > 0.01) {
    for (var i = 0; i < 6; i++) {
      let x = (f32(i) - 2.5) * 0.235;
      let q = vec2f(p.x - x, p.y - FLOOR);
      let tall = 0.33 * fire * (0.8 + 0.3 * rand(i, 3));
      let u = q.y / tall;
      if (u < 0.0 || u > 1.15 || abs(q.x) > 0.1) {
        continue;
      }
      let n = cloud(vec2f(q.x * 26.0 + f32(i) * 7.0, q.y * 15.0 - t * 5.5));
      let w = (0.011 + 0.045 * u) * (0.55 + 0.9 * n) * smoothstep(1.12, 0.55, u);
      let much = smoothstep(1.0, 0.0, abs(q.x + (n - 0.5) * 0.05 * u) / max(w, 0.001));
      col += mix(vec3f(1.0, 0.16, 0.02), vec3f(1.0, 0.78, 0.36), much * (1.0 - 0.6 * u)) * much * 2.1 * min(fire * 2.0, 1.0);
      col += vec3f(1.0, 0.34, 0.08) * exp(-length(q - vec2f(0.0, tall * 0.4)) * 13.0) * 0.4 * fire;
    }
  }
  return col;
}

// Light that one sees because of the haze: the moving lamps and the lasers.
fn haze(p: vec2f, px: f32) -> vec3f {
  let t = uniforms.now.x;
  let smoke = 0.45 + 0.95 * cloud(vec2f(p.x * 3.2 + t * 0.07, p.y * 4.4 - t * 0.035)) * (0.5 + 0.8 * noise(vec2f(p.x * 9.0 - t * 0.16, p.y * 12.0)));
  var col = wash() * 0.075 * smoke * exp(-abs(p.y - 0.02) * 3.4);
  for (var i = 0; i < 14; i++) {
    let b = uniforms.beams[i];
    if (b.w < 0.01) {
      continue;
    }
    let d = p - b.xy;
    let way = vec2f(sin(b.z), -cos(b.z));
    let along = dot(d, way);
    let off = abs(d.x * way.y - d.y * way.x);
    let own = hue(i / 2);
    let w = 0.0055 + max(along, 0.0) * 0.055;
    let much = exp(-off * off / (w * w)) * smoothstep(-0.004, 0.02, along) / (1.0 + max(along, 0.0) * 3.2);
    col += mix(own, vec3f(1.0), 0.16 * exp(-along * 9.0)) * much * b.w * smoke * 0.85;
    // The lamp itself, and its shine in the eye.
    let r = length(d);
    let face = exp(-abs(b.z) * 0.7);
    col += (vec3f(1.0) * exp(-r * r * 36000.0) + own * (0.0016 / (r + 0.008)) * face * 0.5) * b.w * 1.1;
  }
  let l = uniforms.laser;
  if (l.z > 0.01) {
    let own = mix(uniforms.two.rgb, vec3f(0.2, 1.0, 0.45), 0.35);
    for (var k = 0; k < 2; k++) {
      let side = f32(k) * 2.0 - 1.0;
      let d = p - vec2f(side * 0.44, FLOOR + 0.065);
      let r = length(d);
      let angle = atan2(d.x, d.y) + side * l.x;
      // A fan of thin lines: the nearest one counts.
      let gap = l.y;
      let i = clamp(round(angle / gap), -5.0, 5.0);
      let off = abs(angle - i * gap) * r;
      let w = 0.0009 + px * 0.55;
      let line = exp(-off * off / (w * w)) + 0.12 * exp(-off * 150.0);
      let bits = 0.45 + 0.75 * noise(vec2f(r * 16.0 - t * 1.3, i * 3.0 + f32(k) * 40.0)) * smoke;
      col += own * line * bits * l.z * smoothstep(0.0, 0.03, r) * (1.0 - 0.35 * r);
    }
  }
  return col;
}

struct Front { col: vec3f, much: f32 };

// Rows of people from behind. The nearer, the larger and the darker.
fn people(p: vec2f, px: f32) -> Front {
  var out: Front;
  out.col = vec3f(0.0);
  out.much = 0.0;
  if (p.y > 0.24) {
    return out;
  }
  let t = uniforms.now.x;
  let hands = uniforms.crowd.x;
  let ballad = uniforms.crowd.y;
  let hop = uniforms.crowd.z;
  let light = wash();
  for (var k = 0; k < 5; k++) {
    let n = f32(k);
    let size = 0.021 * pow(1.62, n);
    let base = FLOOR - 0.012 - 0.052 * n - 0.011 * n * n;
    if (p.y > base + size * 5.6) {
      continue;
    }
    let step_ = size * 2.15;
    let c = floor(p.x / step_ + 0.5 * f32(k % 2));
    var body = 0.0;
    var rim = 0.0;
    var spark = vec3f(0.0);
    for (var m = -1; m <= 1; m++) {
      let i = i32(c) + m;
      let h = rand(i, k * 13 + 1);
      let g = rand(i, k * 13 + 2);
      let r = rand(i, k * 13 + 3);
      let own = hop * (0.35 + 0.65 * g);
      let sway = ballad * 0.22 * sin(t * 1.05 + h * 0.9 + n * 0.4);
      let x = (f32(i) - 0.5 * f32(k % 2) + 0.5 + (h - 0.5) * 0.5) * step_;
      let q = (p - vec2f(x, base + size * (0.55 * (g - 0.5) + 0.55 * own))) / size - vec2f(sway, 0.0);
      let soft = px / size;
      // Head, neck and shoulders. Some wear long hair, a cap or a knot.
      var d = length((q - vec2f(0.0, 0.62)) * vec2f(1.14, 1.0)) - 0.46;
      if (r > 0.62) {
        d = min(d, limb(q, vec2f(0.0, 0.6), vec2f(0.0, -0.2), 0.47, 0.4));
      } else if (r < 0.13) {
        d = min(d, length(q - vec2f(0.05, 1.2)) - 0.19);
      } else if (r < 0.26) {
        d = min(d, max(length((q - vec2f(0.0, 0.76)) * vec2f(1.0, 1.15)) - 0.5, 0.72 - q.y));
      }
      d = min(d, limb(q, vec2f(0.0, 0.2), vec2f(0.0, -0.1), 0.2, 0.24));
      let shoulder = vec2f(max(abs(q.x) - 0.42, 0.0), q.y + 0.72);
      d = min(d, length(shoulder * vec2f(1.0, 0.85)) - 0.5);
      d = min(d, max(abs(q.x) - 0.9, q.y + 0.8));
      // Arms go up one after the other as it builds, and beat the air at the drop.
      let up = smoothstep(h * 0.72, h * 0.72 + 0.28, hands);
      let light_up = smoothstep(g * 1.5, g * 1.5 + 0.2, ballad);
      if (up > 0.02 || light_up > 0.02) {
        let pump = 0.28 * hop * (0.4 + g);
        let both = step(0.45, r) * up;
        for (var side = -1.0; side < 1.5; side += 2.0) {
          let much = select(both, max(up, light_up), side > 0.0);
          if (much < 0.02) {
            continue;
          }
          let lean = 0.16 * sin(t * (1.2 + g) + h * 9.0 + side);
          let a = vec2f(side * 0.74, -0.42);
          let e = mix(vec2f(side * 1.0, -1.1), vec2f(side * (0.95 + 0.12 * g), 0.42 + 0.3 * h), much);
          let w = mix(vec2f(side * 0.8, -1.0), vec2f(side * 0.72 + lean + 0.2 * side * h, 1.72 + 0.55 * h + pump), much);
          d = min(d, min(limb(q, a, e, 0.2, 0.145), limb(q, e, w, 0.14, 0.095)));
          let palm = w + normalize(w - e) * 0.16;
          if (light_up > 0.4 && side > 0.0) {
            // A phone with its lamp on.
            let f = q - palm - vec2f(0.0, 0.1);
            d = min(d, plate(f, vec2f(0.1, 0.19)));
            let far = length(f - vec2f(0.0, 0.08)) * size;
            spark += vec3f(1.0, 0.97, 0.88) * light_up * (exp(-far * far * 90000.0) * 2.4 + 0.0011 / (far + 0.004) * 0.45 * exp(-far * 14.0));
          } else {
            d = min(d, length((q - palm) * vec2f(1.0, 0.8)) - 0.135);
            d = min(d, limb(q, palm, palm + vec2f(0.07 * side, 0.26), 0.06, 0.035));
            d = min(d, limb(q, palm, palm + vec2f(-0.07 * side, 0.25), 0.05, 0.035));
            d = min(d, limb(q, palm, palm + vec2f(-0.2 * side, 0.08), 0.045, 0.035));
          }
        }
      }
      let hit = cover(d, soft + 0.012);
      // The light comes from the stage: from above, and from the middle.
      let face = clamp(0.28 + 0.62 * q.y - 0.42 * clamp(p.x * 3.0, -1.0, 1.0) * q.x, 0.0, 1.0);
      let edge = (0.8 * smoothstep(-0.085, -0.005, d) + 0.2 * smoothstep(-0.34, 0.0, d)) * hit * face;
      if (hit > body) {
        rim = edge * (0.7 + 0.6 * h);
      } else {
        rim *= 1.0 - hit * 0.6;
      }
      body = max(body, hit);
    }
    // Between the rows hangs haze with the light of the stage.
    let deep = 1.0 - n / 5.0;
    let cloth = vec3f(0.005, 0.005, 0.01) + light * (0.02 + 0.05 * deep) + light * rim * (0.2 + 0.36 * deep);
    out.col = mix(out.col, cloth, body) + spark;
    out.much = max(out.much * (1.0 - body), body);
    let below = cover(p.y - base, 0.01) * (1.0 - body);
    out.col += light * 0.025 * deep * below;
  }
  return out;
}

// Paper that falls for a while after the drop, each piece turning in the light.
fn paper(p: vec2f, px: f32) -> vec4f {
  let age = uniforms.drop.y;
  if (age <= 0.0 || age > 14.0) {
    return vec4f(0.0);
  }
  var out = vec4f(0.0);
  let light = wash();
  for (var k = 0; k < 4; k++) {
    let near = 1.0 + 0.55 * f32(k);
    let grid = 15.0 / near;
    // First it is shot up, then it sinks and drifts.
    let rise = 0.95 * (1.0 - exp(-age * 2.4));
    let fall = 0.085 * near * age;
    let q = p - vec2f(0.05 * sin(age * 0.7 + f32(k) * 2.0), rise - fall - 0.62);
    let g = q * grid;
    let c = vec2i(floor(g));
    let h = rand(c.x + k * 91, c.y);
    if (h > 0.62 || abs(q.y) > 0.72) {
      continue;
    }
    let spin = age * (2.0 + 5.0 * h) + h * 40.0;
    let spot = vec2f(0.28) + 0.44 * vec2f(rand(c.y, c.x + k), h * 1.6) + 0.12 * vec2f(sin(age * 1.6 + h * 30.0), cos(age * 1.1 + h * 17.0));
    let d = (g - vec2f(c) - spot) / grid / near;
    let co = cos(spin * 0.6);
    let si = sin(spin * 0.6);
    let e = vec2f(d.x * co + d.y * si, -d.x * si + d.y * co);
    let turned = abs(cos(spin));
    let hit = cover(plate(e, vec2f(0.0048, 0.0028 * turned + 0.0003)), px / near + 0.0002) * smoothstep(0.0, 0.25, age) * smoothstep(14.0, 9.0, age);
    let own = mix(hue(c.x + c.y + 300), vec3f(1.0), 0.28 * step(0.75, fract(h * 13.0)));
    let col = own * (0.14 + 0.62 * turned) * (0.4 + light) + vec3f(1.0) * pow(turned, 24.0) * 0.4;
    out = vec4f(mix(out.rgb, col, hit), max(out.a, hit));
  }
  return out;
}

fn whole(p: vec2f, uv: vec2f, px: f32) -> vec4f {
  // A narrow screen stands nearer to the middle of the stage.
  let zoom = clamp(shape() / 1.6, 0.5, 1.12);
  let q = vec2f(p.x, (p.y + 0.02) ) / zoom - vec2f(0.0, 0.02 + 0.09 * (1.0 / zoom - 1.0));
  let e = px / zoom;
  var col = stage(q, e);
  // Nearer than the edge of the stage the light goes over all heads.
  col += haze(q, e) * smoothstep(FLOOR - 0.1, FLOOR + 0.02, q.y);
  let front = people(q, e);
  col = col * (1.0 - front.much) + front.col;
  let bits = paper(q, e);
  col = mix(col, bits.rgb, bits.a);
  col += wash() * 0.03 * cloud(q * 3.0 + vec2f(uniforms.now.x * 0.05, 0.0));
  let corner = uv - 0.5;
  col *= 1.0 - dot(corner, corner) * 0.8;
  col = 1.0 - exp(-col * 1.7);
  col = max(mix(vec3f(dot(col, vec3f(0.3, 0.59, 0.11))), col, 1.2), vec3f(0.0));
  col += (rand(i32(uv.x * 2048.0), i32(uv.y * 2048.0)) - 0.5) / 220.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}

fn shade(at: vec2f) -> vec4f {
  let uv = uniforms.box.xy + at * uniforms.box.zw;
  let px = clamp(fwidth(uv.y), 0.0002, 0.01);
  return whole(vec2f((uv.x - 0.5) * shape(), 0.5 - uv.y), uv, px);
}
`;

/** Without the cover: the screens show its colors. */
export const stageShader = `${picture}
fn art(q: vec2f) -> vec3f {
  let wave = 0.5 + 0.5 * sin(q.x * 5.0 + 3.0 * sin(q.y * 4.0 + uniforms.now.x * 0.4));
  return mix(mix(uniforms.one.rgb, uniforms.two.rgb, wave), uniforms.three.rgb, q.y * 0.5) * 0.7;
}
`;

/** For the part with the screens, laid around the picture of the cover. */
export const screenShader = `${picture}
fn art(q: vec2f) -> vec3f {
  let c = sample_content(q).rgb;
  // Lamps are linear, and they shine more than paper.
  return c * c * 0.75 + c * 0.35;
}
`;
