// GPUComputationRenderer injects: uniform sampler2D texVel, texDisp; #define resolution

uniform float uDt;
uniform float uMaxDisp;

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec3 disp = texture2D(texDisp, uv).xyz;
  vec3 vel = texture2D(texVel, uv).xyz;

  disp += vel * uDt;

  // E. Stability: never let a particle wander far from its rest position
  float len = length(disp);
  if (len > uMaxDisp) disp *= uMaxDisp / len;

  gl_FragColor = vec4(disp, 1.0);
}
