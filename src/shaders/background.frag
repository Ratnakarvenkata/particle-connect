uniform vec3 uBase;
uniform vec3 uGlow;
uniform vec2 uResolution;
uniform vec2 uParallax;
uniform float uGlowAmount; // 1 in the hero, fades to plain background below it

// Deep-space backdrop behind the solar system (0 = off)
uniform float uSpace;      // strength, fades in with the solar system
uniform vec4 uSpaceRect;   // centre x, y and half width, height of the area (CSS px, top-left origin)
uniform vec2 uSunPx;       // sun position (CSS px)
uniform float uTime;
uniform vec3 uSpaceDeep;
uniform vec3 uSpaceBlue;
uniform vec3 uSpaceNebula;
uniform vec3 uSunHalo;

// Shooting star (one at a time)
uniform float uMeteorOn;   // 1 while a meteor is flying
uniform vec4 uMeteorPath;  // start xy, end xy (CSS px, relative to the space area centre)
uniform float uMeteorT;    // 0..1 flight progress
uniform float uMeteorLen;  // tail length (CSS px)

// Cloud lightning: light travelling through the nebula, sometimes with a visible bolt
uniform float uBoltOn;     // 1 during an event
uniform vec4 uBoltPath;    // start xy, end xy (CSS px, relative to the space area centre)
uniform float uBoltT;      // 0..1 event progress
uniform float uBoltSeed;
uniform float uBoltVisible; // 1 = also draw the jagged bolt

varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 p = (vUv - 0.5) * aspect;

  // Main navy bloom behind the word, slightly offset by parallax
  float g1 = exp(-dot(p - uParallax * 0.04, p - uParallax * 0.04) * 2.2);
  // Second, fainter layer moving less → faint depth variation
  vec2 q = p - vec2(0.25, -0.18) * aspect.yx - uParallax * 0.015;
  float g2 = exp(-dot(q, q) * 4.0) * 0.35;

  vec3 col = uBase + (uGlow - uBase) * (g1 * 0.75 + g2) * uGlowAmount;

  if (uSpace > 0.001) {
    vec2 css = vec2(vUv.x * uResolution.x, (1.0 - vUv.y) * uResolution.y);
    vec2 d = (css - uSpaceRect.xy) / uSpaceRect.zw;
    float r = length(d);
    // Soft elliptical area that fades into the page at every edge
    float mask = 1.0 - smoothstep(0.45, 1.0, r);
    // Slowly drifting nebula
    vec2 q = css / max(uSpaceRect.w, 1.0);
    float n = fbm(q * 1.6 + vec2(uTime * 0.012, -uTime * 0.008));
    float wisps = fbm(q * 3.1 - vec2(uTime * 0.02, uTime * 0.01));
    vec3 space = mix(uSpaceDeep, uSpaceBlue, clamp(n * 0.9 + (1.0 - r) * 0.35, 0.0, 1.0));
    space += uSpaceNebula * smoothstep(0.5, 0.85, wisps) * 0.35;
    // Warm halo around the sun, fading into the blue
    float sd = length(css - uSunPx) / max(uSpaceRect.w, 1.0);
    space += uSunHalo * exp(-sd * sd * 9.0) * 0.18;
    col = mix(col, space, mask * uSpace);

    if (uBoltOn > 0.5) {
      float t = uBoltT;
      // Two soft pulses + afterglow (≤ 2 flashes per event; events are seconds apart)
      float pulse = max(exp(-pow((t - 0.12) / 0.06, 2.0)), 0.75 * exp(-pow((t - 0.45) / 0.08, 2.0)));
      pulse = max(pulse, 0.25 * smoothstep(0.45, 0.55, t) * (1.0 - smoothstep(0.55, 1.0, t)));
      vec2 A = uSpaceRect.xy + uBoltPath.xy;
      vec2 B = uSpaceRect.xy + uBoltPath.zw;
      // (a) Light travels along the path and lights the cloud wisps from inside
      vec2 P = mix(A, B, smoothstep(0.0, 0.6, t));
      vec2 dp = (css - P) / max(uSpaceRect.w * 0.45, 1.0);
      float glow = exp(-dot(dp, dp) * 2.2);
      float cloud = 0.35 + smoothstep(0.35, 0.8, wisps) + 0.6 * n;
      vec3 boltColour = vec3(0.72, 0.84, 1.0);
      col += boltColour * glow * cloud * pulse * 0.32 * mask * uSpace;
      // (b) Jagged bolt along the same path, revealed quickly from the start point
      if (uBoltVisible > 0.5) {
        vec2 ab = B - A;
        float L = max(length(ab), 1.0);
        vec2 dir = ab / L;
        vec2 nrm = vec2(-dir.y, dir.x);
        vec2 rel = css - A;
        float s = dot(rel, dir) / L;                 // 0..1 along the path
        float reveal = smoothstep(0.0, 0.18, t);
        if (s > 0.0 && s < reveal) {
          float off = (vnoise(vec2(s * 9.0, uBoltSeed)) - 0.5) * L * 0.16
                    + (vnoise(vec2(s * 31.0, uBoltSeed + 7.0)) - 0.5) * L * 0.05;
          float d = abs(dot(rel, nrm) - off);
          float core = exp(-d * d / 0.9);
          float halo = exp(-d * d / 60.0) * 0.35;
          float taper = 1.0 - smoothstep(0.7, 1.0, s);
          col += vec3(0.88, 0.94, 1.0) * (core + halo) * taper * pulse * 0.9 * (1.0 - smoothstep(0.75, 1.2, r)) * uSpace;
        }
      }
    }

    if (uMeteorOn > 0.5) {
      vec2 A = uSpaceRect.xy + uMeteorPath.xy;
      vec2 B = uSpaceRect.xy + uMeteorPath.zw;
      float t = uMeteorT;
      vec2 head = mix(A, B, t);
      vec2 dir = normalize(B - A);
      vec2 tail = head - dir * uMeteorLen * smoothstep(0.0, 0.3, t); // tail grows as it gathers speed
      // Distance from this pixel to the streak (tail → head)
      vec2 pa = css - tail;
      vec2 ba = head - tail;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0), 0.0, 1.0);
      float dist = length(pa - ba * h);
      float width = mix(0.5, 1.8, h);                     // thin tail, thicker near the head
      float streak = exp(-dist * dist / (width * width)) * h * h;
      vec2 dh = css - head;
      float headGlow = exp(-dot(dh, dh) / 30.0) + 0.35 * exp(-dot(dh, dh) / 400.0);
      float env = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.75, 1.0, t));
      vec3 mc = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.96, 0.88), h);
      float area = (1.0 - smoothstep(0.75, 1.2, r)) * uSpace;   // stays within the space area
      col += mc * (streak * 0.95 + headGlow * 0.7) * env * area;
    }
  }
  // Sub-LSB dithering to prevent gradient banding (not visible as texture)
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
