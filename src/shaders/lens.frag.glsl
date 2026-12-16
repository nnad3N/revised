precision highp float;

uniform sampler2D uImage;
uniform vec2 uLensCenter;
uniform float uLensSize;
uniform float uBezelWidth;
uniform float uZoom;
uniform float uPress;
uniform vec2 uShadowDir;
uniform float uTexelSize;

const float REFRACTION = 0.01;

varying vec2 vUv;

void main() {
  vec2 point = vUv - uLensCenter;
  float lift = clamp(uPress, 0.0, 1.0);
  float radius = uLensSize * 0.5 * (1.0 + lift * 0.035);
  float dist = length(point);
  float sdf = dist - radius;
  vec2 normal = point / max(dist, 0.00001);
  float aa = max(uTexelSize * 0.85, 0.0005);
  float inside = 1.0 - smoothstep(-aa, aa, sdf);

  // Key light is above-left; the short offset keeps the pickup close to the
  // painting while lifting slightly as the lens is held.
  float normalDotShadow = dot(normal, uShadowDir);
  vec2 shadowOffset = uShadowDir * mix(0.007, 0.016, lift);
  float shadowSpread = mix(0.001, 0.004, lift);
  float shadowSoftness = mix(0.013, 0.024, lift);
  float shadowSdf = length(point - shadowOffset) - (radius + shadowSpread);
  float shadowSide = smoothstep(-0.35, 0.25, normalDotShadow);
  float castShadow =
    (1.0 - smoothstep(-aa, shadowSoftness, shadowSdf)) *
    (1.0 - inside) *
    shadowSide;

  vec2 contactOffset = uShadowDir * 0.004;
  float contactSdf = length(point - contactOffset) - (radius + 0.001);
  float contactSide = smoothstep(-0.65, 0.35, normalDotShadow);
  float contactShadow =
    (1.0 - smoothstep(-aa, 0.008, contactSdf)) *
    (1.0 - inside) *
    (1.0 - lift) *
    contactSide;

  float shadowOpacity =
    1.0 -
    (1.0 - castShadow * mix(0.27, 0.20, lift)) *
    (1.0 - contactShadow * 0.12);

  float bevelDepth = -sdf;
  float bevelJoinSoftness = max(0.0012, uBezelWidth * 0.08);

  // A flat face meeting a ground, planar bevel has a real crease: the surface
  // normal changes over a very short distance at the join. Keep the bevel
  // planar, then antialias only that join instead of rounding it into the face.
  float bevel =
    inside *
    (1.0 -
      smoothstep(
        uBezelWidth - bevelJoinSoftness,
        uBezelWidth + bevelJoinSoftness,
        bevelDepth
      ));
  float activeZoom = uZoom + lift * 0.08;
  float activeRefraction = REFRACTION * (1.0 + lift * 0.32);
  float refractionBevel = bevel * smoothstep(0.0, uBezelWidth * 0.3, bevelDepth);

  vec2 magnifiedUv = uLensCenter + point / activeZoom;
  vec2 refractedUv = magnifiedUv - normal * refractionBevel * activeRefraction;
  refractedUv = clamp(refractedUv, vec2(0.001), vec2(0.999));

  // Keep texture2D in uniform control flow (no non-uniform if/return/discard
  // before sampling) so GPU 2x2 quad mipmap derivatives stay valid everywhere.
  float aberration = refractionBevel * (0.00055 + lift * 0.00015);
  float red = texture2D(
    uImage,
    clamp(refractedUv - normal * aberration, vec2(0.001), vec2(0.999))
  ).r;
  float green = texture2D(uImage, refractedUv).g;
  float blue = texture2D(
    uImage,
    clamp(refractedUv + normal * aberration, vec2(0.001), vec2(0.999))
  ).b;
  vec3 glass = vec3(red, green, blue);

  // The face is flat, so it does not carry a painted-on reflection. The angled
  // bevel alone catches the top-left key light and darkens slightly opposite it.
  vec2 lightDirection = -uShadowDir;
  float towardLight = max(dot(normal, lightDirection), 0.0);
  float awayFromLight = max(dot(normal, -lightDirection), 0.0);
  float bevelHighlight = pow(towardLight, 5.0) * bevel;
  float bevelShade = pow(awayFromLight, 2.0) * bevel;

  glass = mix(glass, vec3(0.82, 0.91, 1.0), bevel * 0.025);
  glass += vec3(1.0, 0.985, 0.95) * bevelHighlight * 0.30;
  glass *= 1.0 - bevelShade * 0.055;

  // Premultiplied output keeps the lens edge crisp and draws shadows cleanly
  // over the underlying responsive image.
  float alpha = inside + (1.0 - inside) * shadowOpacity;
  gl_FragColor = vec4(glass * inside, alpha);
}
