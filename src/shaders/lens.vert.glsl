attribute vec2 aPosition;

uniform vec2 uLensCenter;
uniform float uQuadHalfSize;

varying vec2 vUv;

void main() {
  vUv = uLensCenter + aPosition * uQuadHalfSize;
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}
