// Shared motion model. Included by the particle, network and simulation shaders so
// every system computes exactly the same base position for a particle.

uniform float uTime;
uniform float uFormation;    // 0 = scattered, 1 = word formed
uniform float uStagger;      // fraction of formation used for per-particle delay
uniform float uSpread;       // scatter volume scale (1.0 intro, >1 after dissolve)
uniform float uScatterDrift; // world units
uniform float uArc;          // curved travel strength
uniform float uBreath;       // world units of living-typography drift

float easeInOutCubic(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
}

float localProgress(float phase) {
  return clamp((uFormation - phase * uStagger) / (1.0 - uStagger), 0.0, 1.0);
}

vec3 organicDrift(vec3 p, float seed, float t) {
  return vec3(
    sin(t * 0.61 + seed * 6.2831 + p.y * 0.9) + 0.5 * sin(t * 1.13 + seed * 17.0 + p.z * 1.3),
    cos(t * 0.53 + seed * 4.1 + p.x * 0.8) + 0.5 * cos(t * 0.97 + seed * 11.0 + p.y * 1.1),
    sin(t * 0.47 + seed * 9.3 + p.x * 0.5)
  ) * 0.6667;
}

vec3 basePosition(vec3 scatter, vec3 target, float seed, float phase) {
  float e = easeInOutCubic(localProgress(phase));
  vec3 s = scatter * uSpread + organicDrift(scatter, seed, uTime * 0.25) * uScatterDrift;
  vec3 travel = target - s;
  // Perpendicular swirl that peaks mid-flight → curved, non-linear paths
  vec3 swirl = vec3(-travel.y, travel.x, travel.y * 0.3) * (seed - 0.5) * uArc;
  vec3 p = mix(s, target, e) + swirl * sin(3.14159265 * e);
  // Living typography: gentle breathing once formed
  p += organicDrift(target * 3.0, seed, uTime) * uBreath * e;
  return p;
}
