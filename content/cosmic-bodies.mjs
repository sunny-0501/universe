// 本项目原创衍生实现 / Project-authored adaptation for this astronomy blog.
// The geometry, distributions and shaders below are not the original site's code.
// Uses only the injected, unmodified Three.js r180 exports and ASTRO primitives;
// the caller owns the supplied local textures and every registered GPU resource.
// No imports, downloads, DOM access, animation loop, lights or scatter animation.

const TAU = Math.PI * 2;
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;

function randomFrom(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let bits = Math.imul(seed ^ seed >>> 15, 1 | seed);
    bits = bits + Math.imul(bits ^ bits >>> 7, 61 | bits) ^ bits;
    return ((bits ^ bits >>> 14) >>> 0) / 4294967296;
  };
}

function gaussian(random) {
  let spare = 0, hasSpare = false;
  return () => {
    if (hasSpare) { hasSpare = false; return spare; }
    const length = Math.sqrt(-2 * Math.log(Math.max(1e-9, random())));
    const angle = TAU * random();
    spare = length * Math.sin(angle);
    hasSpare = true;
    return length * Math.cos(angle);
  };
}

const COSMIC_NOISE = `
float cosmicHash(vec3 p) {
  p = fract(p * .3183099 + vec3(.173, .317, .491));
  p *= 17.;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float cosmicNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 weight = fract(p);
  weight = weight * weight * (3. - 2. * weight);
  return mix(
    mix(mix(cosmicHash(cell), cosmicHash(cell + vec3(1., 0., 0.)), weight.x),
        mix(cosmicHash(cell + vec3(0., 1., 0.)), cosmicHash(cell + vec3(1., 1., 0.)), weight.x), weight.y),
    mix(mix(cosmicHash(cell + vec3(0., 0., 1.)), cosmicHash(cell + vec3(1., 0., 1.)), weight.x),
        mix(cosmicHash(cell + vec3(0., 1., 1.)), cosmicHash(cell + vec3(1., 1., 1.)), weight.x), weight.y), weight.z);
}
`;

// Optical depth through a finite exponential molecular layer. Sampling toward
// the eye keeps foreground stars clear while reddening stars behind the lanes.
const GALAXY_EXTINCTION = `
float galaxyColumn(float height) {
  return height > 0. ? .5 * exp(-height) : 1. - .5 * exp(height);
}
vec3 galaxyTransmission(vec3 point, vec3 eye) {
  vec3 ray = eye - point;
  float travel = min(length(ray), 5.2);
  ray = normalize(ray);
  float thickness = .032 + length(point.xz) * .003;
  float crossing = clamp(-point.y * sign(ray.y) / max(.025, abs(ray.y)), 0., travel);
  vec3 samplePoint = point + ray * crossing;
  float radius = length(samplePoint.xz);
  float angle = atan(samplePoint.z, samplePoint.x);
  float winding = log((radius + .28) / .43) * 1.31 - .38;
  float ridge = pow(.5 + .5 * cos((angle - winding + .09) * 4.), 15.);
  float structure = .28 + .72 * cosmicNoise(samplePoint * 19.7);
  float h0 = point.y / thickness;
  float h1 = (point.y + ray.y * travel) / thickness;
  float column = abs(galaxyColumn(h0) - galaxyColumn(h1)) / max(.015, abs(ray.y));
  float grazing = travel / (2. * thickness) * exp(-abs(h0));
  column = mix(grazing, column, smoothstep(.015, .08, abs(ray.y)));
  float opticalDepth = (.025 + .72 * ridge) * structure * min(5.5, column);
  opticalDepth *= exp(-radius * .16) * (1. - smoothstep(4.35, 5.15, radius));
  return exp(-vec3(.72, .95, 1.30) * opticalDepth);
}`;

const STAR_VERTEX = `
attribute vec3 aColor;
attribute float aSize, aFlux;
uniform float uDpr, uPointScale, uMaxPoint;
uniform vec3 uGalaxyEyeLocal;
varying vec3 vStarColor;
varying float vStarFlux;
${COSMIC_NOISE}
${GALAXY_EXTINCTION}
void main() {
  vec4 viewPosition = modelViewMatrix * vec4(position, 1.);
  float worldScale = length(modelMatrix[0].xyz);
  float perspective = clamp(5. * projectionMatrix[1][1] * worldScale / max(.05, -viewPosition.z), .08, 6.);
  float requestedSize = aSize * uDpr * uPointScale * perspective;
  // Subpixel energy is conserved instead of turning all 132k stars into white dots.
  float drawnSize = clamp(requestedSize, 1., uMaxPoint * uDpr);
  gl_PointSize = drawnSize;
  vStarColor = aColor * galaxyTransmission(position, uGalaxyEyeLocal);
  vStarFlux = aFlux * min(1., requestedSize * requestedSize / (drawnSize * drawnSize));
  gl_Position = projectionMatrix * viewPosition;
}`;

const STAR_FRAGMENT = `
uniform float uOpacity, uWing;
varying vec3 vStarColor;
varying float vStarFlux;
void main() {
  vec2 point = gl_PointCoord * 2. - 1.;
  float radius2 = dot(point, point);
  if (radius2 > 1.) discard;
  float edge = 1. - smoothstep(.66, 1., radius2);
  // Compact seeing core with a restrained photographic wing, never a flat disk.
  float profile = (exp(-radius2 * 8.2) + uWing * exp(-radius2 * 2.3)) * edge;
  gl_FragColor = vec4(vStarColor * vStarFlux, profile * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const GLOW_VERTEX = `
uniform float uRadius;
varying vec2 vGlowPoint;
void main() {
  vec4 center = modelViewMatrix * vec4(0., 0., 0., 1.);
  vec2 worldScale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  center.xy += position.xy * uRadius * worldScale;
  vGlowPoint = uv * 2. - 1.;
  gl_Position = projectionMatrix * center;
}`;

const GLOW_FRAGMENT = `
uniform vec3 uColor;
uniform float uOpacity, uStrength, uFalloff;
varying vec2 vGlowPoint;
void main() {
  float radius2 = dot(vGlowPoint, vGlowPoint);
  if (radius2 > 1.) discard;
  float envelope = exp(-radius2 * uFalloff) * (1. - smoothstep(.52, 1., radius2));
  gl_FragColor = vec4(uColor, envelope * uStrength * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DISK_VERTEX = `
varying vec2 vDiskPoint;
void main() {
  vDiskPoint = position.xy * 5.2;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

const DISK_FRAGMENT = `
uniform float uOpacity;
varying vec2 vDiskPoint;
${COSMIC_NOISE}
void main() {
  float radius = length(vDiskPoint);
  if (radius > 5.2) discard;
  float angle = atan(vDiskPoint.y, vDiskPoint.x);
  vec3 point = vec3(vDiskPoint.x, 0., vDiskPoint.y);
  float coarse = cosmicNoise(point * 3.1);
  float medium = cosmicNoise(point * 10.7 + vec3(4.1, 1.7, 8.3));
  float grain = cosmicNoise(point * 35.9 + vec3(1.2, 8.3, 3.7));
  float winding = log((radius + .28) / .43) * 1.31 - .38;
  float ridges = 0., knots = 0.;
  for (int index = 0; index < 4; index++) {
    float arm = float(index);
    float center = arm * 1.570796327 + winding + .095 * sin(radius * 3.3 + arm * 1.7);
    float separation = 1. - cos(angle - center - (coarse - .5) * .13);
    float armWeight = mod(arm, 2.) < .5 ? 1. : .68;
    ridges += exp(-separation * 27.) * armWeight;
    knots += exp(-separation * 104.) * smoothstep(.43, .78, medium) * armWeight;
  }
  float spurs = pow(.5 + .5 * cos((angle - winding - .22 * sin(radius * 2.2)) * 8.), 19.);
  float breakup = .13 + .43 * coarse + .28 * medium + .16 * grain;
  float unresolved = exp(-radius * .88) * .115;
  unresolved += (ridges * .62 + knots * .30 + spurs * .075)
    * exp(-radius * .32) * smoothstep(.30, 1.05, radius) * breakup;
  float taper = 1. - smoothstep(4.05, 5.2, radius);
  vec3 color = mix(vec3(.79, .61, .39), vec3(.22, .38, .64), smoothstep(.5, 2.4, radius));
  color = mix(color, vec3(.62, .40, .43), min(.12, knots * .085));
  gl_FragColor = vec4(color, unresolved * taper * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const DUST_VERTEX = `
attribute vec2 aCorner, aExtent;
attribute vec3 aTangent;
attribute float aDensity;
varying vec2 vDustPoint;
varying vec3 vDustLocal;
varying float vDustDensity;
void main() {
  // Real positions and tilted cloudlets retain parallax through the disk's
  // thickness; they are not a screen-facing black overlay on every star.
  float tilt = .27 * sin(dot(position, vec3(13.7, 21.1, 9.3)));
  vec3 across = vec3(-aTangent.z, tilt, aTangent.x);
  vec3 local = position + aTangent * aCorner.x * aExtent.x
    + across * aCorner.y * aExtent.y;
  vDustPoint = aCorner;
  vDustLocal = local;
  vDustDensity = aDensity;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 1.);
}`;

const DUST_FRAGMENT = `
uniform float uOpacity;
varying vec2 vDustPoint;
varying vec3 vDustLocal;
varying float vDustDensity;
${COSMIC_NOISE}
void main() {
  float radius2 = dot(vDustPoint, vDustPoint);
  if (radius2 > 1.) discard;
  float coarse = cosmicNoise(vDustLocal * 19.);
  float fineGrain = cosmicNoise(vDustLocal * 67. + vec3(8.1, 2.7, 4.3));
  float breakup = smoothstep(.23, .76, coarse * .70 + fineGrain * .30);
  float profile = exp(-radius2 * 2.8) * (1. - smoothstep(.35, 1., radius2));
  vec3 extinctionColor = mix(vec3(.006, .007, .010), vec3(.024, .018, .013), coarse);
  float opticalDepth = profile * breakup * vDustDensity;
  gl_FragColor = vec4(extinctionColor, (1. - exp(-opticalDepth)) * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const EMISSION_FRAGMENT = `
uniform float uOpacity;
varying vec2 vDustPoint;
varying vec3 vDustLocal;
varying float vDustDensity;
${COSMIC_NOISE}
void main() {
  float radius2 = dot(vDustPoint, vDustPoint);
  if (radius2 > 1.) discard;
  float structure = cosmicNoise(vDustLocal * 43.);
  float filaments = cosmicNoise(vDustLocal * 117. + vec3(2.7, 8.1, 1.3));
  float envelope = exp(-radius2 * 3.1) * (1. - smoothstep(.45, 1., radius2));
  float gas = smoothstep(.20, .77, structure * .72 + filaments * .28);
  float core = exp(-radius2 * 28.) * .22;
  // Desaturated H-alpha with a small dusty reflection component, not neon pink.
  vec3 color = mix(vec3(.55, .17, .19), vec3(.27, .35, .43), structure * .37);
  gl_FragColor = vec4(color, (gas * envelope + core) * vDustDensity * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function quadGeometry(THREE) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0
  ], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}

function spiralAngle(radius, arm) {
  return arm * TAU / 4 + Math.log((radius + .28) / .43) * 1.31
    + .095 * Math.sin(radius * 3.3 + arm * 1.7) - .38;
}

/**
 * A single coherent galaxy in local XZ, Y thickness; no placement on caller root.
 * 132,000 desktop / 51,000 mobile stars, 2,400 / 1,100 absorbing dust clumps.
 * Seven owned geometries, nine owned materials/draw calls; no new textures.
 * time is seconds, opacity is 0..1, pixelRatio is the renderer's actual DPR.
 */
export function buildGalaxy({ THREE, ASTRO, mobile, root, ownGeometry, ownMaterial }) {
  const random = randomFrom(0x47A1A9), normal = gaussian(random);
  const disk = new THREE.Group();
  disk.name = 'cosmic-galaxy-coherent-disk';
  root.add(disk);
  const pointMaterials = [], lightMaterials = [];
  const counts = mobile ? [30000, 12500, 7500, 1000] : [78000, 34000, 18000, 2000];
  const starCount = counts[0] + counts[1] + counts[2] + counts[3];
  const dustCount = mobile ? 1100 : 2400;
  const eyeLocal = new THREE.Vector3(0, 5, 8), inverseDisk = disk.matrixWorld.clone();
  function syncGalaxyView(_renderer, _scene, camera) {
    inverseDisk.copy(disk.matrixWorld).invert();
    eyeLocal.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverseDisk);
  }

  // Fixed star-forming associations make broken, branching arms, not four wires.
  const associations = [];
  for (let arm = 0; arm < 4; arm++) {
    for (let index = 0; index < 44; index++) {
      const radius = .55 + 4.14 * Math.pow((index + .2 + random() * .6) / 44, .77);
      associations.push({ radius, arm, offset: normal() * .035, width: .035 + random() * .065 });
    }
  }

  function radialDisk() {
    let radius;
    do { radius = -.79 * Math.log(Math.max(1e-12, random() * random() * random())); }
    while (radius > 4.96);
    return Math.max(.045, radius);
  }

  function makeStars(count, layer) {
    const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count), fluxes = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      let x, y, z, radius, angle;
      let warmth = 0, brightness = 1;
      if (layer === 2) {
        // A true Gaussian volume plus a fainter thick nuclear population.
        const spread = random() < .79 ? .30 : .59;
        x = clamp(normal(), -3.1, 3.1) * spread * 1.24;
        z = clamp(normal(), -3.1, 3.1) * spread * .83;
        y = clamp(normal(), -2.8, 2.8) * spread * .58;
        radius = Math.hypot(x, z);
        warmth = .77 + random() * .23;
      } else {
        const armPick = random();
        const arm = armPick < .34 ? 0 : armPick < .68 ? 2 : armPick < .84 ? 1 : 3;
        if (layer === 1) {
          const association = associations[Math.floor(random() * associations.length)];
          radius = clamp(association.radius + normal() * association.width * 1.7, .34, 4.96);
          angle = spiralAngle(radius, association.arm) + association.offset
            + normal() * (.023 + .025 / (radius + .4));
          // Spurs and looser associations bridge the arm's bright knots.
          if (random() < .24) angle += .10 + .10 * Math.sin(radius * 2.1);
          brightness = .77 + random() * .39;
          warmth = random() * .19;
        } else {
          radius = radialDisk();
          angle = random() < .27 ? random() * TAU : spiralAngle(radius, arm)
            + normal() * (.135 + .21 / (radius + .45));
          warmth = clamp(.64 - radius * .084 + normal() * .16, .05, .9);
        }
        const scaleHeight = layer === 1 ? .015 + .025 * Math.exp(-radius)
          : .043 + .068 * Math.exp(-radius * .85) + radius * .005;
        y = clamp(normal(), -2.7, 2.7) * scaleHeight;
        y += .024 * Math.sin(angle * 2. + radius * 1.3) * radius / 5.;
        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius;
      }
      // The hot/cold mixture is deliberately restrained: no neon blue arms.
      const colorOffset = index * 3, white = .68 + random() * .30;
      colors[colorOffset] = white * (.78 + warmth * .30);
      colors[colorOffset + 1] = white * (.86 + warmth * .055);
      colors[colorOffset + 2] = white * (1.02 - warmth * .43);
      positions[colorOffset] = x;
      positions[colorOffset + 1] = y;
      positions[colorOffset + 2] = z;
      const luminosity = Math.pow(random(), layer === 3 ? 5 : 2.8);
      if (layer === 3) {
        sizes[index] = .96 + luminosity * 2.05;
        fluxes[index] = .43 + luminosity * .92;
      } else {
        sizes[index] = (layer === 1 ? .48 : .31) + luminosity * (layer === 2 ? .48 : .64);
        fluxes[index] = brightness * (layer === 2 ? .29 + luminosity * .39 : .25 + luminosity * .53);
      }
    }
    const geometry = ownGeometry(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aFlux', new THREE.BufferAttribute(fluxes, 1));
    geometry.computeBoundingSphere();
    const material = ownMaterial(new THREE.ShaderMaterial({
      uniforms: {
        uOpacity: { value: 0 }, uDpr: { value: 1 }, uPointScale: { value: 1 },
        uMaxPoint: { value: layer === 3 ? 5 : layer === 1 ? 2.8 : 2.1 },
        uWing: { value: layer === 3 ? .055 : .010 }, uGalaxyEyeLocal: { value: eyeLocal }
      },
      vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT,
      transparent: true, opacity: 0, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending
    }));
    const points = new THREE.Points(geometry, material);
    points.name = ['galaxy-fine-old-disk', 'galaxy-fragmented-young-arms', 'galaxy-volume-golden-bulge', 'galaxy-sparse-bright-stars'][layer];
    points.renderOrder = 12 + layer;
    points.onBeforeRender = syncGalaxyView;
    disk.add(points);
    pointMaterials.push(material);
  }
  for (let layer = 0; layer < counts.length; layer++) makeStars(counts[layer], layer);

  const glowGeometry = ownGeometry(quadGeometry(THREE));
  function addGlow(name, radius, color, strength, falloff, order) {
    const material = ownMaterial(new THREE.ShaderMaterial({
      uniforms: {
        uRadius: { value: radius }, uColor: { value: new THREE.Color(...color) },
        uOpacity: { value: 0 }, uStrength: { value: strength }, uFalloff: { value: falloff }
      },
      vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT,
      transparent: true, opacity: 0, depthWrite: false, depthTest: true,
      blending: THREE.AdditiveBlending
    }));
    const glow = new THREE.Mesh(glowGeometry, material);
    glow.name = name;
    glow.frustumCulled = false; // Vertex-expanded, view-facing glow, including edge-on.
    glow.renderOrder = order;
    disk.add(glow);
    lightMaterials.push(material);
  }
  addGlow('galaxy-soft-nuclear-halo', 2.45, [.86, .67, .43], .13, 5.1, 8);
  addGlow('galaxy-soft-nuclear-light', .95, [.98, .81, .56], .37, 7.8, 9);

  // Unresolved starlight joins the individual stars into a luminous galaxy.
  // It shares the two core billboards' quad and follows the same arm equation.
  const diskMaterial = ownMaterial(new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: DISK_VERTEX, fragmentShader: DISK_FRAGMENT,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending
  }));
  const diskLight = new THREE.Mesh(glowGeometry, diskMaterial);
  diskLight.name = 'galaxy-unresolved-starlight';
  diskLight.rotation.x = Math.PI / 2;
  diskLight.scale.setScalar(5.2);
  diskLight.renderOrder = 7;
  disk.add(diskLight);
  lightMaterials.push(diskMaterial);

  // Two bounded batches: absorbing molecular cloudlets and sparse H-II regions.
  // Both follow the associations/arm tangent, with genuine vertical dispersion.
  function makeCloudLayer(emission) {
    const positions = [], corners = [], extents = [], tangents = [], densities = [], indices = [];
    const cornerPattern = [-1, -1, 1, -1, 1, 1, -1, 1];
    const count = emission ? associations.length / (mobile ? 2 : 1) : dustCount;
    for (let index = 0; index < count; index++) {
      const association = emission ? associations[index * (mobile ? 2 : 1)] : null;
      const arm = emission ? association.arm : index % 4;
      const radius = emission ? association.radius + normal() * association.width * .6
        : .49 + 4.27 * Math.pow((Math.floor(index / 4) + random()) / Math.ceil(dustCount / 4), .77);
      const angle = spiralAngle(radius, arm) + (emission ? association.offset + .018 : -.09)
        + normal() * (emission ? .017 : .035 + .026 / (radius + .5));
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      const y = normal() * (emission ? .023 : .020 + radius * .003)
        + .024 * Math.sin(angle * 2. + radius * 1.3) * radius / 5.;
      const turn = angle + Math.atan2(radius * 1.31 / (radius + .28), 1.) + normal() * .23;
      const extentX = emission ? .035 + random() * .082 : .045 + random() * .155;
      const extentY = emission ? .025 + random() * .058 : .022 + random() * .065;
      const gaps = .18 + .82 * Math.pow(.5 + .5 * Math.sin(radius * 9.3 + arm * 2.6), 1.8);
      const density = emission ? (.10 + random() * .18) * smoothRadius(radius)
        : (.18 + random() * .42) * gaps;
      for (let corner = 0; corner < 4; corner++) {
        positions.push(x, y, z);
        corners.push(cornerPattern[corner * 2], cornerPattern[corner * 2 + 1]);
        extents.push(extentX, extentY);
        tangents.push(Math.cos(turn), 0, Math.sin(turn));
        densities.push(density);
      }
      const first = index * 4;
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    const geometry = ownGeometry(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
    geometry.setAttribute('aExtent', new THREE.Float32BufferAttribute(extents, 2));
    geometry.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
    geometry.setAttribute('aDensity', new THREE.Float32BufferAttribute(densities, 1));
    geometry.setIndex(indices);
    const material = ownMaterial(new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: DUST_VERTEX, fragmentShader: emission ? EMISSION_FRAGMENT : DUST_FRAGMENT,
      transparent: true, opacity: 0, depthWrite: false, depthTest: true,
      side: THREE.DoubleSide, forceSinglePass: true,
      blending: emission ? THREE.AdditiveBlending : THREE.NormalBlending
    }));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = emission ? 'galaxy-embedded-hydrogen-associations' : 'galaxy-dark-molecular-lanes';
    mesh.frustumCulled = false;
    // Extinguish unresolved light first; resolved stars carry their own depth-
    // dependent extinction, so nearby stars remain visible above dark lanes.
    mesh.renderOrder = emission ? 10 : 11;
    disk.add(mesh);
    return material;
  }
  function smoothRadius(radius) { return clamp((radius - .6) / .55); }
  const dustMaterial = makeCloudLayer(false);
  lightMaterials.push(makeCloudLayer(true));

  function update(time, opacity, pixelRatio, pointScale = 1) {
    const alpha = clamp(finite(opacity, 0));
    const ratio = clamp(finite(pixelRatio, 1), .5, 4);
    const sizeScale = clamp(finite(pointScale, 1), 0, 8);
    disk.visible = alpha > 0;
    disk.rotation.y = finite(time, 0) * .0055 % TAU;
    for (let index = 0; index < pointMaterials.length; index++) {
      const material = pointMaterials[index];
      material.opacity = alpha;
      material.uniforms.uOpacity.value = alpha;
      material.uniforms.uDpr.value = ratio;
      material.uniforms.uPointScale.value = sizeScale;
    }
    for (let index = 0; index < lightMaterials.length; index++) {
      lightMaterials[index].opacity = alpha;
      lightMaterials[index].uniforms.uOpacity.value = alpha;
    }
    dustMaterial.opacity = alpha;
    dustMaterial.uniforms.uOpacity.value = alpha;
  }
  update(0, 0, 1);
  return { update, starCount, dustCount, extent: 5.2 };
}

const EARTH_VERTEX_DECLARATIONS = `
varying vec3 vEarthLocal, vEarthNormalWorld, vEarthNormalView, vEarthView;
`;

const EARTH_FRAGMENT_DECLARATIONS = `
#ifndef COSMIC_CLOUD_TAPS
  #define COSMIC_CLOUD_TAPS 1
#endif
uniform vec3 uEarthSunWorld, uEarthSunLocal;
uniform float uEarthTime;
uniform sampler2D uEarthCloudMap;
uniform mat4 uEarthCloudFromGround;
uniform mat3 uEarthCloudUvTransform;
varying vec3 vEarthLocal, vEarthNormalWorld, vEarthNormalView, vEarthView;
${COSMIC_NOISE}
float cosmicCloudDepth(float coverage) {
  return pow(clamp(coverage, 0., 1.), .68) * 2.15;
}
vec2 cosmicCloudUv(vec3 point) {
  point = normalize(point);
  // Inverse of ASTRO's UVs after the geometry's PI/2 meridian correction.
  vec2 cloudUv = vec2(fract(atan(point.x, point.z) / 6.283185307 + 1.),
    .5 + asin(clamp(point.y, -1., 1.)) / 3.141592654);
  return (uEarthCloudUvTransform * vec3(cloudUv, 1.)).xy;
}
float cosmicCloudShadow(vec3 point) {
  float sunHeight = dot(point, uEarthSunLocal);
  // Trace toward the actual elevated cloud shell, not a fixed UV offset.
  float distanceToCloud = sqrt(sunHeight * sunHeight + .016064) - sunHeight;
  vec3 cloudPoint = (uEarthCloudFromGround * vec4(point + uEarthSunLocal * distanceToCloud, 1.)).xyz;
  vec2 cloudUv = cosmicCloudUv(cloudPoint);
  float coverage = texture2D(uEarthCloudMap, cloudUv).g;
  #if COSMIC_CLOUD_TAPS > 1
    vec2 penumbra = vec2(.00075, .00038);
    coverage = coverage * .5
      + texture2D(uEarthCloudMap, vec2(fract(cloudUv.x + penumbra.x), clamp(cloudUv.y + penumbra.y, 0., 1.))).g * .25
      + texture2D(uEarthCloudMap, vec2(fract(cloudUv.x - penumbra.x), clamp(cloudUv.y - penumbra.y, 0., 1.))).g * .25;
  #endif
  float transmission = exp(-cosmicCloudDepth(coverage) * .58 / max(.32, sunHeight));
  return mix(1., transmission, smoothstep(-.01, .08, sunHeight));
}
vec3 cosmicSunTransmission(float sunHeight) {
  float airMass = clamp(1. / max(.08, sunHeight + .18) - .85, 0., 6.);
  return exp(-vec3(.035, .070, .16) * airMass);
}
`;

function patchEarthVertex(shader) {
  shader.vertexShader = EARTH_VERTEX_DECLARATIONS + shader.vertexShader;
  shader.vertexShader = shader.vertexShader
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vEarthLocal = position;
      vEarthNormalWorld = normalize(mat3(modelMatrix) * normal);
      vEarthNormalView = normalize(normalMatrix * normal);`)
    .replace('#include <project_vertex>', `#include <project_vertex>
      vEarthView = -mvPosition.xyz;`);
}

const ATMOSPHERE_VERTEX = `
uniform float uRadius;
varying vec3 vAirPoint;
void main() {
  vAirPoint = position * uRadius;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

const ATMOSPHERE_FRAGMENT = `
uniform vec3 uSunLocal, uCameraLocal;
uniform float uOpacity, uStrength, uRadius, uRayleigh, uMie;
varying vec3 vAirPoint;
void main() {
  // Finite single-scattering integration in planet radii: the ground clips the
  // view ray, and the planet shadows samples beyond the solar horizon.
  vec3 ray = normalize(vAirPoint - uCameraLocal);
  float b = dot(uCameraLocal, ray);
  float cameraRadius2 = dot(uCameraLocal, uCameraLocal);
  float outerDiscriminant = b * b - cameraRadius2 + uRadius * uRadius;
  if (outerDiscriminant <= 0.) discard;
  float outerRoot = sqrt(outerDiscriminant);
  float pathStart = max(0., -b - outerRoot);
  float pathEnd = -b + outerRoot;
  float groundDiscriminant = b * b - cameraRadius2 + 1.;
  if (groundDiscriminant > 0.) {
    float groundHit = -b - sqrt(groundDiscriminant);
    if (groundHit > pathStart) pathEnd = min(pathEnd, groundHit);
  }
  float stride = max(0., pathEnd - pathStart) / float(COSMIC_AIR_SAMPLES);
  vec3 betaR = vec3(14., 32., 76.) * uRayleigh;
  vec3 betaM = vec3(10.) * uMie;
  vec2 scaleHeight = vec2(.0028, .0009);
  float phaseCos = dot(-ray, -uSunLocal);
  float phaseR = .059683104 * (1. + phaseCos * phaseCos);
  float anisotropy = .76;
  float phaseM = .079577472 * (1. - anisotropy * anisotropy)
    / pow(max(.055, 1. + anisotropy * anisotropy - 2. * anisotropy * phaseCos), 1.5);
  vec2 viewColumn = vec2(0.);
  vec3 scattering = vec3(0.);
  for (int index = 0; index < COSMIC_AIR_SAMPLES; index++) {
    vec3 point = uCameraLocal + ray * (pathStart + (float(index) + .5) * stride);
    float radius = max(1., length(point));
    float height = radius - 1.;
    vec2 density = exp(-height / scaleHeight);
    vec2 stepColumn = density * stride;
    float sunHeight = dot(point / radius, uSunLocal);
    float horizon = -sqrt(max(0., 1. - 1. / (radius * radius)));
    float sunlight = smoothstep(horizon - .006, horizon + .010, sunHeight);
    // Curved-path air mass avoids a singularity at the terminator.
    vec2 sunColumn = density * scaleHeight * 2.
      / max(vec2(.025), sqrt(vec2(sunHeight * sunHeight) + 2. * scaleHeight) + sunHeight);
    vec2 opticalColumn = viewColumn + stepColumn * .5 + sunColumn;
    vec3 transmission = exp(-betaR * opticalColumn.x - betaM * opticalColumn.y);
    scattering += transmission * (betaR * density.x * phaseR + betaM * density.y * phaseM)
      * stride * sunlight;
    viewColumn += stepColumn;
  }
  #if COSMIC_AIR_ADDITIVE == 1
    gl_FragColor = vec4(scattering * uStrength, uOpacity);
  #else
    float extinction = min(.72, 1. - exp(-dot(betaR * viewColumn.x + betaM * viewColumn.y,
      vec3(.2126, .7152, .0722))));
    gl_FragColor = vec4(scattering * uStrength / max(.001, extinction), extinction * uOpacity);
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Compressed presentation orbit, independent of Earth's daily texture rotation.
// The same absolute-time path is shared by WebGL and the software fallback.
const LUNAR_ORBIT = Object.freeze({ radius: 1.8, period: 48, phase: 2.5, inclination: .30, node: -.28 });
export function sampleLunarOrbit(time) {
  const phase = (LUNAR_ORBIT.phase + finite(time, 0) * TAU / LUNAR_ORBIT.period) % TAU;
  const x = Math.cos(phase) * LUNAR_ORBIT.radius;
  const y = Math.sin(phase) * LUNAR_ORBIT.radius * Math.sin(LUNAR_ORBIT.inclination);
  const z = -Math.sin(phase) * LUNAR_ORBIT.radius * Math.cos(LUNAR_ORBIT.inclination);
  const c = Math.cos(LUNAR_ORBIT.node), s = Math.sin(LUNAR_ORBIT.node);
  return { x: c * x - s * y, y: s * x + c * y, z, phase };
}

/**
 * Unit-radius Earth, shared high-detail shell, independently moving clouds,
 * two thin, day-lit atmospheric shells and a tidally oriented orbiting moon.
 * Two owned geometries, five owned materials, five meshes, no new textures.
 * maps.{earth,clouds,moon} are caller-owned local Texture objects; external
 * lighting should point from world [-.65,.55,.74] toward the planet center.
 */
export function buildEarth({ THREE, ASTRO, mobile, root, maps, ownGeometry, ownMaterial }) {
  if (!maps?.earth || !maps?.clouds || !maps?.moon) {
    throw new TypeError('buildEarth requires caller-owned local earth, clouds and moon textures.');
  }
  const sunWorld = new THREE.Vector3(-.65, .55, .74).normalize();
  const earthUniforms = {
    uEarthSunWorld: { value: sunWorld }, uEarthSunLocal: { value: sunWorld.clone() },
    uEarthTime: { value: 0 }, uEarthCloudMap: { value: maps.clouds },
    uEarthCloudFromGround: { value: root.matrixWorld.clone() },
    uEarthCloudUvTransform: { value: maps.clouds.matrix }
  };
  const surfaceGeometry = ownGeometry(new ASTRO.SphereGeometry(1, mobile ? 96 : 160, mobile ? 64 : 112));
  // ASTRO's U=.25 faces +Z (the Americas in this specific 2048x1024 map).
  // Rebase the mesh meridian by PI/2, then y=1.45 presents ~97 E / Asia,
  // without mirroring UVs or mutating the caller's shared texture transform.
  surfaceGeometry.rotateY(Math.PI / 2);
  const earthMaterial = ownMaterial(new THREE.MeshStandardMaterial({
    map: maps.earth, color: '#ffffff', roughness: .94, metalness: 0,
    defines: { COSMIC_CLOUD_TAPS: mobile ? 1 : 3 },
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending
  }));
  earthMaterial.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, earthUniforms);
    patchEarthVertex(shader);
    shader.fragmentShader = EARTH_FRAGMENT_DECLARATIONS + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Classify the actual local albedo, not a procedural continent guess.
        vec3 earthAlbedo = diffuseColor.rgb;
        float blueExcess = earthAlbedo.b - max(earthAlbedo.r * 1.12, earthAlbedo.g * .92);
        float oceanMask = smoothstep(.0005, .018, blueExcess)
          * (1. - smoothstep(.28, .6, max(earthAlbedo.r, max(earthAlbedo.g, earthAlbedo.b))));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float waterGrain = cosmicNoise(vEarthLocal * 48.);
        roughnessFactor = mix(.94, .23 + waterGrain * .075, oceanMask);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float footprint = max(length(dFdx(vEarthLocal)), length(dFdy(vEarthLocal)));
        float waveFilter = 1. - smoothstep(.008, .028, footprint);
        float waveHeight = sin(dot(vEarthLocal, vec3(138., 19., 94.)) + uEarthTime * .12)
          * cos(dot(vEarthLocal, vec3(-46., 118., 73.)) - uEarthTime * .09) * .00013 * waveFilter;
        vec3 dpdx = dFdx(-vEarthView), dpdy = dFdy(-vEarthView);
        vec3 tangentX = cross(dpdy, normal), tangentY = cross(normal, dpdx);
        float determinant = dot(dpdx, tangentX);
        vec3 gradient = (tangentX * dFdx(waveHeight) + tangentY * dFdy(waveHeight))
          * sign(determinant) / max(abs(determinant), 1e-10);
        normal = normalize(normal - oceanMask * gradient / max(1., length(gradient) / .055));`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        // Water's dielectric F0, with glints produced by the existing GGX light.
        material.specularColor = mix(material.specularColor, vec3(.0204), oceanMask);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float earthSun = dot(normalize(vEarthNormalWorld), uEarthSunWorld);
        float earthDay = smoothstep(-.065, .12, earthSun);
        float cloudShadow = cosmicCloudShadow(normalize(vEarthLocal));
        vec3 earthTransmission = cosmicSunTransmission(earthSun);
        reflectedLight.directDiffuse *= earthTransmission * earthDay * cloudShadow;
        reflectedLight.directSpecular *= earthTransmission * earthDay * cloudShadow;
        reflectedLight.indirectDiffuse *= mix(.012, .34, earthDay);
        reflectedLight.indirectSpecular *= earthDay * .25;`);
  };
  earthMaterial.customProgramCacheKey = () => 'cosmic-earth-shadowed-ggx-r180-v3';
  const globe = new THREE.Mesh(surfaceGeometry, earthMaterial);
  globe.name = 'cosmic-earth-local-daymap';
  root.add(globe);

  const cloudMaterial = ownMaterial(new THREE.MeshStandardMaterial({
    map: maps.clouds, alphaMap: maps.clouds, color: '#ffffff', roughness: 1, metalness: 0,
    bumpMap: maps.clouds, bumpScale: .0015,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending
  }));
  cloudMaterial.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, earthUniforms);
    patchEarthVertex(shader);
    shader.fragmentShader = EARTH_FRAGMENT_DECLARATIONS + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        float cloudCoverage = texture2D(map, vMapUv).g;
        float cloudDetail = cosmicNoise(vEarthLocal * ${mobile ? '91.' : '167.'});
        float cloudDepth = cosmicCloudDepth(cloudCoverage) * (.90 + cloudDetail * .20);
        // Coverage controls optical depth rather than darkening albedo twice.
        diffuseColor.rgb = vec3(.98, .99, 1.) * mix(.88, 1., smoothstep(.04, .72, cloudCoverage));`)
      .replace('#include <alphamap_fragment>', `
        diffuseColor.a = opacity * (1. - exp(-cloudDepth));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float cloudSun = dot(normalize(vEarthNormalWorld), uEarthSunWorld);
        float cloudDay = smoothstep(-.085, .13, cloudSun);
        vec3 cloudTransmission = cosmicSunTransmission(cloudSun);
        reflectedLight.directDiffuse *= cloudTransmission * cloudDay * mix(.76, 1.04, 1. - exp(-cloudDepth));
        reflectedLight.directSpecular *= cloudDay * .15;
        reflectedLight.indirectDiffuse *= mix(.014, .48, cloudDay);
        reflectedLight.indirectSpecular *= cloudDay * .12;`);
  };
  cloudMaterial.customProgramCacheKey = () => mobile ? 'cosmic-cloud-optical-mobile-v3' : 'cosmic-cloud-optical-v3';
  const clouds = new THREE.Mesh(surfaceGeometry, cloudMaterial);
  clouds.name = 'cosmic-earth-independent-clouds';
  clouds.scale.setScalar(1.008);
  clouds.renderOrder = 1;
  root.add(clouds);
  const inverseGround = globe.matrixWorld.clone();
  globe.onBeforeRender = () => {
    // Read final matrices at draw time, including the journey's quaternion
    // alignment and user dragging; never alter the shared texture transforms.
    inverseGround.copy(globe.matrixWorld).invert();
    earthUniforms.uEarthSunLocal.value.copy(sunWorld).transformDirection(inverseGround);
    earthUniforms.uEarthCloudFromGround.value.copy(clouds.matrixWorld).invert().multiply(globe.matrixWorld);
  };

  const moonGeometry = ownGeometry(new ASTRO.SphereGeometry(1, mobile ? 40 : 64, mobile ? 28 : 48));
  const moonMaterial = ownMaterial(new THREE.MeshStandardMaterial({
    map: maps.moon, bumpMap: maps.moon, bumpScale: .0035,
    color: '#e0dfdb', roughness: 1, metalness: 0,
    transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.NormalBlending
  }));
  const moon = new THREE.Mesh(moonGeometry, moonMaterial);
  moon.name = 'cosmic-earth-subordinate-moon';
  moon.scale.setScalar(.205);
  const lunarUp = new THREE.Vector3(0, 1, 0);
  const lunarTilt = moon.quaternion.clone().setFromAxisAngle(new THREE.Vector3(1, 0, 0), LUNAR_ORBIT.inclination);
  const lunarPlane = moon.quaternion.clone().setFromAxisAngle(new THREE.Vector3(0, 0, 1), LUNAR_ORBIT.node).multiply(lunarTilt);
  const lunarSpin = moon.quaternion.clone();
  root.add(moon);

  const atmospheres = [];
  function addAtmosphere(name, radius, strength, rayleigh, mie, order, additive) {
    const material = ownMaterial(new THREE.ShaderMaterial({
      defines: { COSMIC_AIR_SAMPLES: mobile ? 3 : 5, COSMIC_AIR_ADDITIVE: additive ? 1 : 0 },
      uniforms: {
        uSunLocal: { value: sunWorld.clone() }, uCameraLocal: { value: new THREE.Vector3(0, 0, 5) },
        uOpacity: { value: 0 }, uStrength: { value: strength }, uRadius: { value: radius },
        uRayleigh: { value: rayleigh }, uMie: { value: mie }
      },
      vertexShader: ATMOSPHERE_VERTEX, fragmentShader: ATMOSPHERE_FRAGMENT,
      transparent: true, opacity: 0, depthWrite: false, depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    }));
    const shell = new THREE.Mesh(surfaceGeometry, material);
    shell.name = name;
    shell.scale.setScalar(radius);
    shell.renderOrder = order;
    const inverseShell = shell.matrixWorld.clone();
    shell.onBeforeRender = (_renderer, _scene, camera) => {
      inverseShell.copy(shell.matrixWorld).invert();
      material.uniforms.uCameraLocal.value.setFromMatrixPosition(camera.matrixWorld)
        .applyMatrix4(inverseShell).multiplyScalar(radius);
      material.uniforms.uSunLocal.value.copy(sunWorld).transformDirection(inverseShell);
    };
    root.add(shell);
    atmospheres.push(shell);
  }
  addAtmosphere('cosmic-earth-thin-cyan-air', 1.014, 1.45, .24, .80, 2, false);
  addAtmosphere('cosmic-earth-soft-daylight-limb', 1.029, 2.1, .76, .20, 3, true);

  function update(time, opacity, pixelRatio) {
    const seconds = finite(time, 0), alpha = clamp(finite(opacity, 0));
    const visible = alpha > 0;
    // Solids use Three's camera-distance sorting. At full opacity they occlude
    // normally; at zero opacity they are hidden and cannot leave a depth ghost.
    const solidDepth = alpha >= .999;
    globe.visible = clouds.visible = moon.visible = visible;
    globe.rotation.y = 1.45 + seconds * .010 % TAU;
    clouds.rotation.y = 1.475 + seconds * .0135 % TAU;
    const lunar = sampleLunarOrbit(seconds);
    moon.position.set(lunar.x, lunar.y, lunar.z);
    // Local +X is the near-side meridian. One turn per orbit keeps it Earth-facing.
    moon.quaternion.copy(lunarPlane).multiply(lunarSpin.setFromAxisAngle(lunarUp, lunar.phase + Math.PI));
    earthUniforms.uEarthTime.value = seconds;
    earthMaterial.opacity = moonMaterial.opacity = alpha;
    earthMaterial.depthWrite = moonMaterial.depthWrite = solidDepth;
    cloudMaterial.opacity = alpha * .90;
    for (let index = 0; index < atmospheres.length; index++) {
      const shell = atmospheres[index];
      shell.visible = visible;
      shell.material.opacity = alpha;
      shell.material.uniforms.uOpacity.value = alpha;
    }
    // pixelRatio is intentionally not applied to physical spherical shells.
  }
  update(0, 0, 1);
  return { update, globe, clouds, moon, atmospheres, radius: 1, moonOrbit: LUNAR_ORBIT };
}
