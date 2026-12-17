// #include common (prepended in NetworkSystem.js)
// Each line vertex reads its own particle AND the opposite endpoint from the shared
// data textures, so lines follow the exact same transformed positions as particles.

attribute vec2 aSimUv;    // this endpoint
attribute vec2 aOtherUv;  // opposite endpoint
attribute float aLinkSeed;

uniform sampler2D tTarget;  // xyz target, w phase
uniform sampler2D tScatter; // xyz scatter, w seed
uniform sampler2D tAttrib;  // x response
uniform sampler2D tDisp;    // GPGPU displacement
uniform float uStretchStart;
uniform float uStretchEnd;
uniform float uCamDist;

varying float vAlpha;
varying float vPulse;

vec3 particlePosition(vec2 uv, out vec3 target, out float progress) {
  vec4 t = texture2D(tTarget, uv);
  vec4 s = texture2D(tScatter, uv);
  float response = texture2D(tAttrib, uv).x;
  target = t.xyz;
  progress = localProgress(t.w);
  return basePosition(s.xyz, t.xyz, s.w, t.w) + texture2D(tDisp, uv).xyz * response;
}

void main() {
  vec3 targetA;
  vec3 targetB;
  float progA;
  float progB;
  vec3 a = particlePosition(aSimUv, targetA, progA);
  vec3 b = particlePosition(aOtherUv, targetB, progB);

  float rest = max(distance(targetA, targetB), 1e-4);
  float stretch = distance(a, b) / rest;
  float stretchFade = 1.0 - smoothstep(uStretchStart, uStretchEnd, stretch);

  // Lines appear only once both endpoints have (nearly) arrived
  float arrive = smoothstep(0.85, 1.0, min(progA, progB));

  vec4 mv = modelViewMatrix * vec4(a, 1.0);
  gl_Position = projectionMatrix * mv;

  float depthFade = 1.0 - clamp((-mv.z - uCamDist) / (uCamDist * 0.6), 0.0, 0.65);
  vAlpha = stretchFade * arrive * depthFade;
  vPulse = 0.65 + 0.35 * sin(uTime * 1.4 + aLinkSeed * 6.2831 + a.x * 0.6);
}
