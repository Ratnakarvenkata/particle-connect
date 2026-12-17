uniform vec3 uPrimary;
uniform vec3 uSecondary;
uniform vec3 uAccent;
uniform vec3 uAccent2;
uniform vec3 uMix; // thresholds: secondary, accent, accent2
uniform float uOpacity;

varying float vBright;
varying float vColorMix;
varying float vAlpha;
varying vec3 vTint;     // section hue of the heading "ink"
varying float vTintAmt;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard; // circular: no square edges

  // Crisp core + restrained halo
  float core = smoothstep(0.5, 0.18, r);
  float halo = exp(-r * r * 22.0) * 0.35;
  float a = clamp(core + halo, 0.0, 1.0);

  // Palette split by per-particle seed (see PARTICLE_MIX in config.js)
  vec3 col = uPrimary;
  col = mix(col, uSecondary, step(uMix.x, vColorMix));
  col = mix(col, uAccent, step(uMix.y, vColorMix));
  col = mix(col, uAccent2, step(uMix.z, vColorMix));
  // Ghost writing: particles in a heading take the section colour
  col = mix(col, vTint, vTintAmt * 0.6);
  // Hot white centre
  col = mix(col, vec3(1.0), smoothstep(0.2, 0.0, r) * 0.35);

  gl_FragColor = vec4(col * vBright, a * vAlpha * uOpacity);
}
