// #include common (prepended in InteractionSim.js)
// GPUComputationRenderer injects: uniform sampler2D texVel, texDisp; #define resolution

uniform sampler2D tTarget;
uniform sampler2D tScatter;
uniform sampler2D tAttrib;

uniform vec3 uPointer;
uniform float uPointerActive; // 0..1, eased
uniform float uAttract;       // 0..1, eased (hold)
uniform float uRadius;
uniform float uRepel;
uniform float uAttractStrength;
uniform float uStiffness;
uniform float uDamping;       // per 1/60 s
uniform float uDt;

uniform vec4 uRipple;         // xyz centre, w start time
uniform vec4 uRippleParams;   // x speed, y width, z strength, w life

void main() {
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec3 disp = texture2D(texDisp, uv).xyz;
  vec3 vel = texture2D(texVel, uv).xyz;
  vec4 tg = texture2D(tTarget, uv);
  vec4 sc = texture2D(tScatter, uv);
  float response = texture2D(tAttrib, uv).x;

  vec3 base = basePosition(sc.xyz, tg.xyz, sc.w, tg.w);
  vec3 p = base + disp * response;

  // C. Momentum / recovery: spring back to rest
  vec3 force = -uStiffness * disp;

  vec3 d = p - uPointer;
  d.z *= 0.6;
  float dist = length(d);
  vec3 dir = d / max(dist, 1e-4);

  // A. Repulsion, smooth (1 - d/R)^2 falloff
  float rep = 1.0 - smoothstep(0.0, uRadius, dist);
  rep *= rep;
  force += dir * rep * uRepel * uPointerActive * (1.0 - uAttract);

  // B. Attraction while held (wider, gentler)
  float att = 1.0 - smoothstep(0.0, uRadius * 1.6, dist);
  force += (uPointer - p) * att * uAttractStrength * uAttract * uPointerActive;

  // D. Propagation: expanding ring from the latest strong pointer impulse
  float age = uTime - uRipple.w;
  if (age > 0.0 && age < uRippleParams.w) {
    vec2 rd = base.xy - uRipple.xy;
    float r = length(rd);
    float ring = exp(-pow((r - age * uRippleParams.x) / uRippleParams.y, 2.0));
    float fade = 1.0 - age / uRippleParams.w;
    force.xy += (rd / max(r, 1e-4)) * ring * fade * uRippleParams.z;
    force.z += ring * fade * uRippleParams.z * (sc.w - 0.5);
  }

  vel += force * uDt;
  vel *= pow(uDamping, uDt * 60.0);

  gl_FragColor = vec4(vel, 1.0);
}
