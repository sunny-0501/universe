// Project-authored camera-local hyperspace; uses only the injected r180 exports.
// The caller owns root's camera position/quaternion and disposes registered resources.
const SPAN = 256;
const TAU = Math.PI * 2;
const clamp01 = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

const MOTION = `
uniform float uTravel;
uniform float uDrift;
uniform float uStretch;
varying float vEnvelope;
varying vec3 vTint;

vec3 warpPosition(out float depth) {
  // Absolute travel, never integrated velocity. Both wrap endpoints are invisible.
  depth = 4.0 + mod(position.z - uTravel, 256.0);
  float angle = uDrift * (0.65 + 0.35 * sin(position.z * 0.11));
  float c = cos(angle), s = sin(angle);
  return vec3(c * position.x - s * position.y,
              s * position.x + c * position.y, -depth);
}

float depthEnvelope(float depth) {
  return smoothstep(4.0, 22.0, depth)
       * (1.0 - smoothstep(208.0, 260.0, depth));
}

float centerOpening(vec3 p) {
  // A dark sightline, with no disk, ring, or screen-covering surface.
  return smoothstep(0.032, 0.063, length(p.xy) / max(4.0, -p.z));
}
`;

const TRAIL_VERTEX = `
attribute vec2 aCorner;
// Half width, maximum length, brightness, cold-blue tint weight.
attribute vec4 aStyle;
varying vec2 vTrail;
${MOTION}
void main() {
  float depth;
  vec3 p = warpPosition(depth);
  vec2 side = normalize(vec2(-p.y, p.x));
  float extent = mix(2.0, aStyle.y, uStretch);
  // All vertices stay in front of the camera, even at the near wrap.
  p.z -= aCorner.y * extent;
  // Bound apparent width near the camera; never produce a broad foreground sheet.
  float halfWidth = min(aStyle.x * mix(0.45, 1.35, uStretch), depth * 0.0035);
  halfWidth *= mix(1.0, 0.18, aCorner.y);
  p.xy += side * aCorner.x * halfWidth;
  vTrail = aCorner;
  vEnvelope = depthEnvelope(depth) * centerOpening(p) * aStyle.z;
  vTint = mix(vec3(0.91, 0.96, 1.0), vec3(0.48, 0.73, 1.0), aStyle.w);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const TRAIL_FRAGMENT = `
uniform float uPower;
uniform float uStretch;
varying vec2 vTrail;
varying float vEnvelope;
varying vec3 vTint;
void main() {
  float across = abs(vTrail.x);
  float edge = 1.0 - smoothstep(0.55, 1.0, across);
  float halo = exp(-across * across * 4.5) * edge;
  float core = exp(-across * across * 42.0);
  // Soft leading tip and a long, progressively dimmer tapered tail.
  float axial = smoothstep(0.0, 0.045, vTrail.y)
              * (1.0 - smoothstep(0.25, 1.0, vTrail.y));
  float alpha = (halo * 0.58 + core * 0.80) * axial * vEnvelope
              * uPower * mix(0.60, 1.0, uStretch);
  vec3 light = mix(vTint, vec3(1.0), core * 0.75);
  gl_FragColor = vec4(light * 1.20, min(alpha, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const POINT_VERTEX = `
attribute vec3 aStar;
uniform float uDpr;
${MOTION}
void main() {
  float depth;
  vec3 p = warpPosition(depth);
  vEnvelope = depthEnvelope(depth) * centerOpening(p) * aStar.y;
  vTint = mix(vec3(0.92, 0.97, 1.0), vec3(0.52, 0.76, 1.0), aStar.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // Physical-pixel ceiling also holds on very high-DPR screens.
  gl_PointSize = min(8.0, clamp(aStar.x * uDpr * 105.0 / max(depth, 12.0),
                               0.9 * uDpr, 4.0 * uDpr));
}`;

const POINT_FRAGMENT = `
uniform float uPower;
varying float vEnvelope;
varying vec3 vTint;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float radius2 = dot(p, p);
  if (radius2 > 1.0) discard;
  float glow = exp(-radius2 * 4.0) * (1.0 - smoothstep(0.65, 1.0, radius2));
  float core = exp(-radius2 * 15.0);
  gl_FragColor = vec4(mix(vTint, vec3(1.0), core * 0.65),
                      min(1.0, (glow * 0.70 + core * 0.65) * vEnvelope * uPower));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * Build into an existing camera-relative Group; forward is local -Z.
 * ownGeometry/ownMaterial register a resource and return that same resource.
 * No renderer, DOM, timers, textures, imports, or per-update allocations.
 * update(timeSeconds, power01, pixelRatio, absoluteTravelUnits, stretch01).
 * Time supplies only a tiny angular drift; travel alone advances the tunnel.
 * Returns { update, trailCount, pointCount }; exactly two static GPU batches.
 */
export function buildWarpTunnel({ THREE, mobile, root, ownGeometry, ownMaterial }) {
  const trailCount = mobile ? 216 : 420;
  const pointCount = mobile ? 220 : 420;
  const xScale = mobile ? 0.52 : 1.48;
  let seed = 0x57415250;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const uniforms = {
    uPower: { value: 0 },
    uTravel: { value: 0 },
    uStretch: { value: 0 },
    uDpr: { value: 1 },
    uDrift: { value: 0 }
  };

  // Indexed quads: four vertices per luminous trail, two narrow triangles.
  const positions = new Float32Array(trailCount * 4 * 3);
  const corners = new Float32Array(trailCount * 4 * 2);
  const styles = new Float32Array(trailCount * 4 * 4);
  const indices = new Uint16Array(trailCount * 6);
  for (let i = 0; i < trailCount; i++) {
    const angle = (i + random() * 0.85) * 2.399963229728653;
    const radius = 8 + Math.pow(random(), 0.72) * 76;
    const x = Math.cos(angle) * radius * xScale;
    const y = Math.sin(angle) * radius;
    const phase = ((i + random()) / trailCount) * SPAN;
    const width = 0.065 + Math.pow(random(), 2) * 0.14;
    const length = 21 + Math.pow(random(), 0.65) * 46.5;
    const brightness = 0.55 + random() * 0.48;
    const cold = Math.pow(random(), 2) * 0.85;
    for (let j = 0; j < 4; j++) {
      const vertex = i * 4 + j;
      const p = vertex * 3, c = vertex * 2, a = vertex * 4;
      positions[p] = x; positions[p + 1] = y; positions[p + 2] = phase;
      corners[c] = j % 2 === 0 ? -1 : 1;
      corners[c + 1] = j < 2 ? 0 : 1;
      styles[a] = width; styles[a + 1] = length;
      styles[a + 2] = brightness; styles[a + 3] = cold;
    }
    const v = i * 4, k = i * 6;
    indices[k] = v; indices[k + 1] = v + 1; indices[k + 2] = v + 2;
    indices[k + 3] = v + 2; indices[k + 4] = v + 1; indices[k + 5] = v + 3;
  }
  const trailGeometry = ownGeometry(new THREE.BufferGeometry());
  trailGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  trailGeometry.setAttribute('aCorner', new THREE.BufferAttribute(corners, 2));
  trailGeometry.setAttribute('aStyle', new THREE.BufferAttribute(styles, 4));
  trailGeometry.setIndex(new THREE.BufferAttribute(indices, 1));

  const starPositions = new Float32Array(pointCount * 3);
  const starStyles = new Float32Array(pointCount * 3);
  for (let i = 0; i < pointCount; i++) {
    const angle = random() * TAU;
    const radius = 8 + Math.pow(random(), 0.72) * 80;
    const p = i * 3;
    starPositions[p] = Math.cos(angle) * radius * xScale;
    starPositions[p + 1] = Math.sin(angle) * radius;
    starPositions[p + 2] = ((i + random()) / pointCount) * SPAN;
    starStyles[p] = 1.15 + random() * 1.8;
    starStyles[p + 1] = 0.65 + random() * 0.55;
    starStyles[p + 2] = Math.pow(random(), 2) * 0.75;
  }
  const pointGeometry = ownGeometry(new THREE.BufferGeometry());
  pointGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  pointGeometry.setAttribute('aStar', new THREE.BufferAttribute(starStyles, 3));

  function material(vertexShader, fragmentShader) {
    return ownMaterial(new THREE.ShaderMaterial({
      uniforms, vertexShader, fragmentShader,
      transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      depthTest: false, depthWrite: false, toneMapped: false, fog: false
    }));
  }
  const trails = new THREE.Mesh(trailGeometry, material(TRAIL_VERTEX, TRAIL_FRAGMENT));
  const points = new THREE.Points(pointGeometry, material(POINT_VERTEX, POINT_FRAGMENT));
  trails.name = 'warp-tapered-streaks';
  points.name = 'warp-deep-stars';
  trails.frustumCulled = false;
  points.frustumCulled = false;
  root.add(trails, points);
  root.visible = false;

  function update(time = 0, power = 0, pixelRatio = 1, travel = 0, stretch = 0) {
    const opacity = clamp01(power);
    root.visible = opacity > 0.001;
    uniforms.uPower.value = opacity;
    uniforms.uStretch.value = clamp01(stretch);
    uniforms.uDpr.value = Number.isFinite(pixelRatio) ? Math.max(0.1, Math.min(3, pixelRatio)) : 1;
    // Reduce the absolute phase on the CPU to preserve shader float precision.
    // No previous frame is read: pausing, repeated updates and reverse seeks agree.
    uniforms.uTravel.value = Number.isFinite(travel) ? ((travel % SPAN) + SPAN) % SPAN : 0;
    uniforms.uDrift.value = Number.isFinite(time) ? Math.sin(time * 0.19) * 0.012 : 0;
  }

  return { update, trailCount, pointCount };
}
