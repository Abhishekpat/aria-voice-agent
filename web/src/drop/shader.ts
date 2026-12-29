// The serum drop, drawn by the graphics card. For every pixel we follow a ray of light:
//   1. walk forward until it touches the drop (`shape` gives the distance to the surface)
//   2. bend it as it enters, and measure how much gel it passes through
//   3. bend it again as it leaves, and look up what is behind: the stage and the big word
// More gel means a deeper amber, which is why the edges are pale and the middle is orange.

export const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0., 1.); }`;

export const FRAGMENT = `#version 300 es
precision highp float;
out vec4 result;
uniform vec2 size, middle, lean;     // canvas size, middle of the drop (pixels), and where it leans
uniform float radius, time;          // radius in pixels
uniform float customer, aria, split; // loudness of each voice, and how far the drop has come apart
uniform float wordShown;
uniform vec3 stageColor;
uniform sampler2D word;

mat2 turn(float a) { float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }

/** Joins two shapes with a soft neck, the way liquids join. */
float melt(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }

vec3 part(int i) {
  float a = time * 1.5 + float(i) * 2.094;
  return split * vec3(cos(a) * .78, sin(a) * .5, sin(a) * .35);
}

/** Distance from a point to the surface of the drop. Negative inside. */
float shape(vec3 p) {
  p.xy -= lean * (1. - split) * (.5 + .5 * p.z);
  float r = mix(1., .56, split) + .07 * aria;
  // Aria's voice pushes the whole surface. The customer's voice sends rings across it.
  float waves = (.024 + .10 * aria) * sin(2.3 * p.x + time * 1.7) * sin(2.1 * p.y - time * 1.3) * sin(2. * p.z + time * 1.1)
              + (.012 + .05 * aria) * sin(4.1 * p.y + time * 2.9) * sin(3.3 * p.x - time * 2.1);
  waves += customer * .05 * sin(9. * length(p.xy - vec2(-.25, .1)) - time * 9.) * smoothstep(1.3, .1, length(p.xy));
  float d = length(p - part(0)) - r;
  d = melt(d, length(p - part(1)) - r * .92, .55);
  d = melt(d, length(p - part(2)) - r * .84, .55);
  return d + waves;
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(.004, -.004);
  return normalize(e.xyy * shape(p + e.xyy) + e.yyx * shape(p + e.yyx) + e.yxy * shape(p + e.yxy) + e.xxx * shape(p + e.xxx));
}

float panel(vec2 p, vec2 half_, float soft) {
  vec2 d = abs(p) - half_;
  return 1. - smoothstep(0., soft, length(max(d, 0.)) + min(max(d.x, d.y), 0.));
}

/** The room around the drop: a window on the left and a strip of light on the right. */
vec3 room(vec3 d) {
  vec3 c = mix(stageColor * .62, stageColor * 1.08, smoothstep(-.9, .7, d.y));
  if (d.z < -.6) return c;
  vec2 u = d.xy / (1.2 + d.z * .4), w = turn(.18) * (u - vec2(-.42, .46));
  float window_ = panel(w, vec2(.17, .21), .03) * (1. - .85 * panel(w, vec2(.008, .3), .006)) * (1. - .85 * panel(w, vec2(.3, .008), .006));
  return c + 1.5 * window_ + .75 * panel(turn(-.25) * (u - vec2(.62, .1)), vec2(.035, .34), .05);
}

/** The flat stage behind the drop, with its shadow, the amber light it throws, and the big word. */
vec3 stage(vec2 p) {
  vec2 px = middle + p * radius;
  float edge = length((px / size - .5) * vec2(1., .9) + vec2(0., -.08));
  vec3 c = mix(stageColor * 1.05, stageColor * .93, smoothstep(.1, .85, edge));
  c = mix(c, vec3(1.), texture(word, px / size).a * wordShown);
  vec2 s = (p - vec2(.16, -1.3)) / vec2(1.05 + .3 * split + .1 * aria, .17);
  c *= 1. - .26 * exp(-dot(s, s) * 1.4) * vec3(.55, .8, 1.);
  vec2 k = (p - vec2(.26, -1.31)) / vec2(.55, .085);
  return c + vec3(.38, .18, -.10) * exp(-dot(k, k) * 1.3);
}

vec3 gel(vec3 p, vec3 ray) {
  vec3 n = normalAt(p), inside = refract(ray, n, 1. / 1.36);
  float gone = .03;
  for (int i = 0; i < 30; i++) {
    float left = -shape(p + inside * gone);
    if (left < .002) break;
    gone += max(left * .8, .012);
  }
  vec3 q = p + inside * gone, m = normalAt(q), leaving = refract(inside, -m, 1.36);
  if (dot(leaving, leaving) < .01) leaving = reflect(inside, -m);

  vec3 behind = room(leaving);
  if (leaving.z < -.15) behind = mix(behind, stage(q.xy + leaving.xy * (q.z + 1.7) / -leaving.z), .8);
  behind += vec3(1., .72, .3) * 1.1 * pow(max(dot(-m, normalize(vec3(-.45, .7, .5))), 0.), 2.5);

  vec3 c = behind * exp(-vec3(.05, .42, 2.1) * gone * .92);
  c += vec3(.95, .55, .08) * .16 * smoothstep(2.1, .2, gone) + vec3(.9, .36, .02) * .18 * smoothstep(-.9, .9, .3 * n.x - n.y);

  for (int i = 0; i < 9; i++) { // tiny air bubbles, rising slowly
    float f = float(i), size_ = .022 + .022 * fract(f * .618);
    vec3 at = vec3(sin(f * 2.4 + time * .21) * .52, mod(f * .37 + time * (.05 + .012 * f), 1.5) - .75, cos(f * 1.7) * .3) * mix(1., .5, split) + part(i % 3) * .9;
    vec3 o = p - at;
    float b = dot(o, inside), h = b * b - dot(o, o) + size_ * size_;
    if (h <= 0. || b >= 0. || -b >= gone) continue;
    float e = sqrt(h) / size_;
    c = mix(c, c * .72 + vec3(.10, .05, 0.), smoothstep(0., .35, e) * (1. - smoothstep(.35, .8, e)));
    c += vec3(.9, .84, .68) * pow(max(dot(normalize(p + inside * (-b - sqrt(h)) - at), normalize(vec3(-.5, .6, .6))), 0.), 18.);
  }

  vec3 mirror = room(reflect(ray, n));
  float shine = .03 + .97 * pow(1. - max(dot(n, -ray), 0.), 5.);
  return mix(c, mirror, clamp(shine, 0., 1.)) + max(mirror - stageColor * 1.08, 0.) * .5;
}

void main() {
  vec2 p = (gl_FragCoord.xy - middle) / radius;
  vec3 c = stage(p), from = vec3(p * .96, 3.), ray = normalize(vec3(p * .03, -1.));
  float along = 0., nearest = 9.;
  bool hit = false;
  if (length(p) < 1.8) for (int i = 0; i < 56; i++) {
    float d = shape(from + ray * along);
    nearest = min(nearest, d);
    if (d < .0015) { hit = true; break; }
    along += d * .82;
    if (along > 5.) break;
  }
  if (hit) c = gel(from + ray * along, ray);
  else c = mix(c, vec3(.88, .57, .17), .6 * smoothstep(1.2 / radius, 0., nearest)); // smooth edge
  result = vec4(c / (1. + max(c - 1., 0.) * .8), 1.);
}`;
