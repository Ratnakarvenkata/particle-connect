uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uMaxOpacity;
uniform float uNetFade; // network fades out while particles write a heading

varying float vAlpha;
varying float vPulse;

void main() {
  if (vAlpha <= 0.002) discard;
  vec3 col = mix(uColorB, uColorA, vPulse);
  gl_FragColor = vec4(col, vAlpha * vPulse * uMaxOpacity * uNetFade);
}
