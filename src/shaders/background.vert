varying vec2 vUv;

void main() {
  vUv = uv;
  // Full-screen quad in clip space, pushed to the far plane
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}
