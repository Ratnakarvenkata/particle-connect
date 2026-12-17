// #include common (prepended in ParticleSystem.js)

attribute vec3 aTarget;
attribute float aSeed;
attribute float aSize;
attribute float aBrightness;
attribute float aPhase;
attribute float aDepth;
attribute float aResponse;
attribute vec2 aSimUv;
// Ghost writing: particles fly from the hero word or the previous heading (aFrom)
// to the next heading (aTo). xy = heading px, z = writing order, w = 1 if it writes.
attribute vec4 aFrom;
attribute vec4 aTo;
// Solar system (end of the chain): A = body type, orbit a, phase, eccentricity;
// B = local offset (AU) and fall delay. Type -1 = not part of the solar system.
attribute vec4 aSolarA;
attribute vec4 aSolarB;

uniform sampler2D tDisp;
uniform float uBaseSize;   // world units
uniform float uPointScale; // CSS px per world unit at distance 1
uniform float uPixelRatio;
uniform float uMinPx;
uniform float uMaxPx;
uniform float uCamDist;

// Ghost-writing chain (uMorph = 0 and uFromHero = 1 → plain hero)
uniform float uMorph;        // 0..1 writing progress of the current segment, driven by scroll
uniform float uWindow;       // share of progress each particle's own flight takes
uniform float uFromHero;     // 1: leaving the CONNECT word, 0: leaving the previous heading
uniform vec2 uFromOrigin;    // previous heading top-left, viewport px
uniform vec2 uToOrigin;      // next heading top-left, viewport px
uniform vec2 uViewport;      // viewport size, px
uniform float uPxToWorld;    // world units per px on the z = 0 plane
uniform float uParticleFade; // segment fade in/out (hand-off to and from the DOM headings)
uniform float uTitlePx;      // on-screen size (CSS px) of particles that form a heading
uniform vec3 uFromColor;     // previous heading's section colour
uniform vec3 uToColor;       // next heading's section colour

// Solar system
uniform float uSolar;        // 0..1 fall-and-form progress (time-based, after "Let's connect.")
uniform vec2 uSolarCenter;   // centre of the solar area, viewport px
uniform float uSolarScale;   // px per AU
uniform float uSolarTilt;    // cos of the view tilt (orbit height squash)
uniform float uSolarSpeed;   // ω = speed / a^1.5
uniform vec3 uMoonHost;      // host planet a, phase, eccentricity
uniform float uMoonOrbit;
uniform vec3 uBodyColor[8];  // 0 sun, 1–5 planets, 6 orbit paths, 7 belt
uniform vec3 uSunCore;
uniform vec3 uMoonColor;
uniform vec3 uStarColor;
uniform vec3 uLetterColor[7]; // centre word: theme colours, travelling as a gradient
uniform float uWordWidth;      // word width (AU)
uniform float uGradientSpeed;  // gradient cycles per second

varying float vBright;
varying float vColorMix;
varying float vAlpha;
varying vec3 vTint;
varying float vTintAmt;

vec3 headingToWorld(vec2 px, vec2 origin) {
  return vec3(
    (origin.x + px.x - uViewport.x * 0.5) * uPxToWorld,
    -(origin.y + px.y - uViewport.y * 0.5) * uPxToWorld,
    0.0
  );
}

// Kepler-like orbit: slightly elliptical, inner bodies faster
vec3 orbitCenter(float a, float phase, float ecc) {
  float ang = phase + uTime * uSolarSpeed / pow(a, 1.5);
  float r = a * (1.0 - ecc * ecc) / (1.0 + ecc * cos(ang));
  return vec3(r * cos(ang), 0.0, r * sin(ang));
}

// Orbit space (x right, z toward viewer, y up) → world, viewed from a tilt
vec3 solarToWorld(vec3 P) {
  float sinT = sqrt(1.0 - uSolarTilt * uSolarTilt);
  vec2 px = vec2(P.x, P.z * uSolarTilt - P.y * sinT) * uSolarScale;
  vec3 w = headingToWorld(px, uSolarCenter);
  w.z = (P.z * sinT + P.y * uSolarTilt) * uSolarScale * uPxToWorld * 0.6;
  return w;
}

void main() {
  float fromHero = uFromHero;

  // Where the particle starts: its place in the living hero word, or in the previous heading
  vec3 heroP = basePosition(position, aTarget, aSeed, aPhase);
  vec3 disp = texture2D(tDisp, aSimUv).xyz * aResponse * fromHero * (1.0 - uMorph);
  heroP += disp;
  vec3 fromP = mix(headingToWorld(aFrom.xy, uFromOrigin), heroP, fromHero);

  // ---- Flight to the next heading, in writing order ----
  float writer = aTo.w;
  float local = clamp((uMorph - aTo.z * (1.0 - uWindow)) / uWindow, 0.0, 1.0);
  float e = easeInOutCubic(local);
  vec3 toP = headingToWorld(aTo.xy, uToOrigin);
  vec3 flight = mix(fromP, toP, e);
  // Curved path: a gentle sideways swing that peaks mid-flight
  flight += vec3(0.0, (aSeed - 0.5) * 1.2, (aSeed - 0.5) * 2.0) * sin(3.14159265 * e);
  vec3 p = mix(fromP, flight, writer);

  // Particles that don't write the next heading drift away and fade at staggered moments
  float leave = smoothstep(aTo.z * 0.5, aTo.z * 0.5 + 0.25, uMorph);
  float idle = leave * (1.0 - writer);
  p.xy *= mix(1.0, 1.0 + 0.35 * idle, fromHero);                                  // hero: spread outward
  p += vec3((aSeed - 0.5) * 1.5, 0.8, 0.0) * idle * uPxToWorld * 90.0 * (1.0 - fromHero); // heading: float off
  float keep = mix(1.0 - leave, 1.0, writer);
  // Extra writers (not part of the previous heading) fade in as they set off
  float appear = mix(mix(smoothstep(0.0, 0.3, local) * writer, 1.0, aFrom.w), 1.0, fromHero);

  // ---- Solar system: fall off the last heading and settle into orbit ----
  float sType = aSolarA.x;
  float solarMember = step(-0.5, sType);
  float ls = 0.0;
  float sPx = 2.0;
  float sAlpha = 1.0;
  float sBright = 1.0;
  vec3 sCol = uStarColor;
  if (uSolar > 0.0001 && solarMember > 0.5) {
    vec3 P = vec3(0.0);
    vec3 S;
    if (sType < 0.5) {
      // Sun: dense core + soft corona, gently breathing
      float core = 1.0 - aSolarA.y;
      P = aSolarB.xyz * (1.0 + 0.05 * sin(uTime * 2.3 + aSolarA.z * 3.0));
      float centre = 1.0 - clamp(length(aSolarB.xyz) / 0.075, 0.0, 1.0);
      sPx = mix(2.0, 3.0, core);
      sAlpha = mix(0.4, 1.0, core);
      sBright = mix(0.85, 1.5, core) + 0.15 * sin(uTime * 4.0 + aSolarA.z * 9.0);
      sCol = mix(uBodyColor[0], uSunCore, centre * core);
      S = solarToWorld(P);
    } else if (sType < 5.5) {
      // Planet: lit on the side facing the sun
      vec3 c = orbitCenter(aSolarA.y, aSolarA.z, aSolarA.w);
      P = c + aSolarB.xyz;
      float day = dot(normalize(aSolarB.xyz + 1e-5), normalize(-c));
      sPx = 2.2;
      sAlpha = 1.0;
      sBright = mix(0.3, 1.35, smoothstep(-0.35, 0.6, day));
      sCol = uBodyColor[int(sType + 0.5)];
      S = solarToWorld(P);
    } else if (sType < 6.5) {
      // Orbit path: faint dots that drift very slowly
      float ang = aSolarA.z + uTime * 0.01;
      float r = aSolarA.y * (1.0 - aSolarA.w * aSolarA.w) / (1.0 + aSolarA.w * cos(ang));
      P = vec3(r * cos(ang), 0.0, r * sin(ang));
      sPx = 1.3;
      sAlpha = 0.28;
      sBright = 0.7;
      sCol = uBodyColor[6];
      S = solarToWorld(P);
    } else if (sType < 7.5) {
      // Asteroid belt
      P = orbitCenter(aSolarA.y, aSolarA.z, aSolarA.w) + vec3(0.0, aSolarB.y, 0.0);
      sPx = 1.2;
      sAlpha = 0.55;
      sBright = 0.75 + 0.2 * fract(aSeed * 13.7);
      sCol = uBodyColor[7];
      S = solarToWorld(P);
    } else if (sType < 8.5) {
      // Moon around the outer planet
      vec3 host = orbitCenter(uMoonHost.x, uMoonHost.y, uMoonHost.z);
      float ang = aSolarA.z + uTime * 1.6;
      P = host + vec3(cos(ang), 0.0, sin(ang)) * uMoonOrbit + aSolarB.xyz;
      float day = dot(normalize(aSolarB.xyz + 1e-5), normalize(-host));
      sPx = 1.6;
      sAlpha = 1.0;
      sBright = mix(0.35, 1.2, smoothstep(-0.35, 0.6, day));
      sCol = uMoonColor;
      S = solarToWorld(P);
    } else if (sType > 9.5) {
      // Centre word (replaces the sun): flat and readable, gently breathing
      vec2 off = aSolarB.xy + vec2(sin(uTime * 0.9 + aSolarA.z * 5.0), cos(uTime * 0.8 + aSolarA.z * 3.0)) * 0.0025;
      S = headingToWorld(off * uSolarScale, uSolarCenter);
      sPx = 2.1;
      sAlpha = 1.0;
      sBright = 1.15 + 0.15 * sin(uTime * 2.0 + aSolarA.z * 7.0);
      // Travelling gradient: theme colours flow left → right across the word and wrap around
      float gu = fract(aSolarB.x / uWordWidth + 0.5 - uTime * uGradientSpeed) * 7.0;
      int gi = int(floor(gu));
      int gj = gi + 1 > 6 ? 0 : gi + 1;
      sCol = mix(uLetterColor[gi], uLetterColor[gj], smoothstep(0.0, 1.0, fract(gu)));
    } else {
      // Distant star (screen-plane position), twinkling
      S = headingToWorld(aSolarB.xy * uSolarScale, uSolarCenter);
      S.z = -uSolarScale * uPxToWorld * 0.5;
      sPx = 1.0 + fract(aSeed * 7.3) * 0.8;
      sAlpha = 0.25 + 0.25 * sin(uTime * 1.7 + aSeed * 50.0);
      sBright = 0.8;
      sCol = uStarColor;
    }
    // Gravity-like fall: sideways motion eases, downward motion accelerates
    ls = clamp((uSolar - aSolarB.w * 0.45) / 0.55, 0.0, 1.0);
    float ex = ls * ls * (3.0 - 2.0 * ls);
    float ey = ls * ls;
    vec3 q = vec3(mix(p.x, S.x, ex), mix(p.y, S.y, ey), mix(p.z, S.z, ex));
    q.x += sin(3.14159265 * ls) * (aSeed - 0.5) * 1.2;
    p = q;
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float dist = max(-mv.z, 0.001);
  float heroPx = clamp(aSize * uBaseSize * uPointScale / dist, uMinPx, uMaxPx);
  float fromPx = mix(uTitlePx, heroPx, fromHero);
  float px = mix(fromPx, uTitlePx, e * writer); // heading "ink" is sized for headings, not the hero word
  px = mix(px, sPx, ls);
  gl_PointSize = px * uPixelRatio;

  // Brightness: per-particle + slow twinkle + glow when disturbed
  float twinkle = 0.82 + 0.18 * sin(uTime * 1.3 + aSeed * 40.0);
  float excite = clamp(length(disp) * 3.0, 0.0, 0.6);
  vBright = aBrightness * twinkle + excite;
  // Pen tip: particles flare as they land, then settle
  float tip = writer * smoothstep(0.55, 0.85, local) * (1.0 - smoothstep(0.85, 1.0, local));
  vBright += tip * 0.9;
  float inHeading = max(e * writer, 1.0 - fromHero);
  vBright += inHeading * 0.45; // heading ink stays bright so hand-offs to the DOM text are smooth

  // Colour: previous section's hue → next section's hue as the particle travels
  vTint = mix(uFromColor, uToColor, e * writer);
  vTintAmt = inHeading;
  // Solar bodies take their own colours, strongly
  vBright = mix(vBright, sBright, ls);
  vTint = mix(vTint, sCol, ls);
  vTintAmt = mix(vTintAmt, 1.6, ls);

  vColorMix = fract(aSeed * 7.137);

  // Depth fade: particles behind the word plane dim, in front stay bright
  float depthFade = 1.0 - clamp((dist - uCamDist) / (uCamDist * 0.6), 0.0, 0.65);
  float chainAlpha = depthFade * (0.85 + 0.15 * aDepth) * keep * appear * uParticleFade;
  // Solar members fade into their body's opacity as they fall; everyone else fades out
  float solarAlpha = mix(chainAlpha, sAlpha * depthFade, smoothstep(0.0, 0.25, ls));
  vAlpha = mix(chainAlpha * (1.0 - uSolar), solarAlpha, solarMember);
}
