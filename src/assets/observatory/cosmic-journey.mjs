// One interstellar crossing, followed by an unhurried approach to Earth.
// One renderer, continuous depth and a matched high-detail Earth crossfade.
import * as THREE from './vendor/three.module.js';
import * as ASTRO from './astronomy-primitives.mjs';
import { buildGalaxy, buildEarth } from './cosmic-bodies.mjs';
import { buildSolarSystem } from './solar-system.mjs';
import { buildWarpTunnel } from './cosmic-warp.mjs';

const DURATION = 9.2;
const TAU = Math.PI * 2;
const ARM = [48, 0, 28];
const SOLAR_SCALE = 2.6;
const HANDOFF = 6.96;
const WARP_START = 1.8;
const WARP_ACCELERATED = 2.24;
const WARP_DECELERATE = 2.54;
const WARP_END = 3.05;
const SOLAR_DEPARTURE = 4.45;
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const smooth = (start, end, value) => {
  const u = clamp((value - start) / (end - start));
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const PHASES = [
  { phase: 'galaxy', end: WARP_START, title: '从银河，出发', subtitle: '沿着旋臂，向熟悉的星光前行。' },
  { phase: 'warp-solar', end: WARP_END, title: '穿越星海', subtitle: '让远方的光，渐渐靠近。' },
  { phase: 'solar', end: SOLAR_DEPARTURE, title: '抵达，太阳系', subtitle: '一颗恒星，八颗行星。' },
  { phase: 'approach-earth', end: 7.18, title: '走近，蔚蓝', subtitle: '沿着行星的轨道，缓缓走近。' },
  { phase: 'earth', end: 8.7, title: '地球，我们的归处', subtitle: '所有遥远的出发，都在这里有了回响。' },
  { phase: 'arrival', end: DURATION, title: '地球，我们的归处', subtitle: '所有遥远的出发，都在这里有了回响。' }
];
const warpEnvelope = time => smooth(WARP_START, WARP_ACCELERATED, time) * (1 - smooth(WARP_DECELERATE, WARP_END, time));
// A cubic smoothstep speed ramp and its integral keep travel deterministic on seeks.
const speedRamp = u => u * u * (3 - 2 * u);
const rampDistance = u => u ** 3 * (1 - u / 2);
function sampleWarp(time) {
  const elapsed = clamp(time, WARP_START, WARP_END) - WARP_START;
  const acceleration = WARP_ACCELERATED - WARP_START;
  const cruise = WARP_DECELERATE - WARP_ACCELERATED;
  const braking = WARP_END - WARP_DECELERATE;
  const rise = clamp(elapsed / acceleration);
  const coast = clamp(elapsed - acceleration, 0, cruise);
  const fall = clamp((elapsed - acceleration - cruise) / braking);
  return {
    speed: 620 * speedRamp(rise) * (1 - speedRamp(fall)),
    distance: 620 * (acceleration * rampDistance(rise) + coast + braking * (fall - rampDistance(fall)))
  };
}

function randomFrom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

// Shape-preserving cubic Hermite interpolation: continuous velocity, no spline
// overshoot through a planet, even across the very unequal interstellar scales.
function flightSpline(keys) {
  const slopes = keys.map(() => [0, 0, 0]);
  for (let i = 1; i < keys.length - 1; i++) {
    const before = keys[i][0] - keys[i - 1][0];
    const after = keys[i + 1][0] - keys[i][0];
    for (let axis = 0; axis < 3; axis++) {
      const left = (keys[i][1][axis] - keys[i - 1][1][axis]) / before;
      const right = (keys[i + 1][1][axis] - keys[i][1][axis]) / after;
      if (left * right <= 0) continue;
      const w1 = 2 * after + before, w2 = after + 2 * before;
      slopes[i][axis] = (w1 + w2) / (w1 / left + w2 / right);
    }
  }
  return (seconds, output) => {
    let index = 0;
    while (index < keys.length - 2 && seconds > keys[index + 1][0]) index++;
    const start = keys[index], end = keys[index + 1], span = end[0] - start[0];
    const u = clamp((seconds - start[0]) / span), u2 = u * u, u3 = u2 * u;
    const a = 2 * u3 - 3 * u2 + 1, b = u3 - 2 * u2 + u;
    const c = -2 * u3 + 3 * u2, d = u3 - u2;
    output.set(
      a * start[1][0] + b * span * slopes[index][0] + c * end[1][0] + d * span * slopes[index + 1][0],
      a * start[1][1] + b * span * slopes[index][1] + c * end[1][1] + d * span * slopes[index + 1][1],
      a * start[1][2] + b * span * slopes[index][2] + c * end[1][2] + d * span * slopes[index + 1][2]
    );
  };
}

const SKY_VERTEX = `
attribute float aSize;
attribute vec3 aTint;
uniform float uDpr;
varying vec3 vTint;
void main() {
  vTint = aTint;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  gl_PointSize = clamp(aSize * uDpr, .65, 3.4 * uDpr);
}`;
const SKY_FRAGMENT = `
uniform float uOpacity;
varying vec3 vTint;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  float r2 = dot(p, p);
  if (r2 > 1.) discard;
  float alpha = exp(-r2 * 8.) + .12 * exp(-r2 * 2.5);
  gl_FragColor = vec4(vTint, alpha * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * The caller owns scheduling, the overlay and its final fade. This module owns
 * only the supplied canvas's WebGL context and its explicitly registered assets.
 * A failed context, local texture or shader rejects; there is no 2D substitute.
 */
export async function createCosmicJourney(canvas, { onPhase = () => {} } = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createCosmicJourney requires a canvas');
  }
  if (typeof onPhase !== 'function') throw new TypeError('onPhase must be a function');

  const geometries = new Set(), materials = new Set(), textures = new Set();
  const ownGeometry = geometry => { geometries.add(geometry); return geometry; };
  const ownMaterial = material => { materials.add(material); return material; };
  const ownTexture = texture => { textures.add(texture); return texture; };
  const initialMobile = Number(globalThis.innerWidth || 1) <= 760;
  const size = { width: 1, height: 1, pixelRatio: 1, pixels: 1, mobile: initialMobile };
  const state = {
    time: 0, phase: 'galaxy', progress: 0, disposed: false, warmed: false, warmupMs: 0,
    galaxyOpacity: 1, solarOpacity: 0, earthOpacity: 0, flightOpacity: 0,
    orbitOpacity: 1, warpPower: 0, warpDistance: 0, warpSpeed: 0, flash: 0
  };
  let renderer = null, scene = null, ready = false, loadTimer = null;
  let camera = null, galaxy = null, earth = null, sky = null, flight = null;
  let sampleCamera = null, sampleTarget = null, lastNotice = '';
  let rejectLoading = null;

  function dispose() {
    if (state.disposed) return;
    state.disposed = true;
    ready = false;
    if (loadTimer !== null) { clearTimeout(loadTimer); loadTimer = null; }
    if (rejectLoading) { rejectLoading(new Error('Cosmic journey disposed while loading')); rejectLoading = null; }
    scene?.clear();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    geometries.clear(); materials.clear(); textures.clear();
    if (renderer) {
      renderer.renderLists?.dispose();
      renderer.dispose();
      // This context belongs exclusively to the opening canvas, never the page.
      renderer.forceContextLoss?.();
    }
  }

  try {
    renderer = new THREE.WebGLRenderer({
      canvas, alpha: false, antialias: true, powerPreference: 'high-performance',
      depth: true, stencil: false, preserveDrawingBuffer: false
    });
    if (renderer.getContext().isContextLost()) throw new Error('Cosmic journey WebGL context unavailable');
    renderer.setClearColor('#02050b', 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.debug.onShaderError = () => { throw new Error('Cosmic journey WebGL shader compilation failed'); };
    scene = new THREE.Scene();
    scene.name = 'cosmic-journey-scene';
    camera = new THREE.PerspectiveCamera(48, 1, .002, 2400);
    camera.name = 'cosmic-journey-camera';

    const ambient = new ASTRO.AmbientLight('#9bb7db', .17);
    const fill = new THREE.HemisphereLight('#c8dfff', '#090b15', .31);
    const earthKey = new THREE.DirectionalLight('#fff3dd', 0);
    earthKey.name = 'journey-earth-sunlight';
    earthKey.position.set(-6.5, 5.5, 7.4);
    scene.add(ambient, fill, earthKey);

    // Keep even the loader's immediately returned Texture in the registry.
    // Late callbacks after a timeout can neither resurrect nor leak a resource.
    const maps = {};
    const definitions = [
      ['saturn', 'saturn.jpg'], ['ring', 'saturn_ring_alpha.png'],
      ['moon', 'moon.jpg'], ['earth', 'earth_daymap.jpg'], ['clouds', 'earth_clouds.jpg']
    ];
    await new Promise((resolve, reject) => {
      rejectLoading = reject;
      let remaining = definitions.length, settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(loadTimer); loadTimer = null; rejectLoading = null;
        if (error) reject(error); else resolve();
      };
      loadTimer = setTimeout(() => finish(new Error('Cosmic journey local textures timed out (8000ms)')), 8000);
      for (const [name, filename] of definitions) {
        const url = new URL(`./textures/${filename}`, import.meta.url).href;
        const texture = ownTexture(new ASTRO.TextureLoader().load(url, loaded => {
          if (state.disposed || settled) { loaded.dispose(); return; }
          loaded.colorSpace = THREE.SRGBColorSpace;
          loaded.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
          maps[name] = loaded;
          remaining--;
          if (!remaining) finish();
        }, undefined, () => finish(new Error(`Cosmic journey texture failed: ${filename}`))));
        texture.colorSpace = THREE.SRGBColorSpace;
      }
    });
    if (state.disposed) throw new Error('Cosmic journey was disposed');
    maps.moonBump = ownTexture(maps.moon.clone());
    maps.moonBump.colorSpace = THREE.LinearSRGBColorSpace;
    maps.moonBump.needsUpdate = true;

    const galaxyRoot = new THREE.Group();
    galaxyRoot.name = 'journey-galaxy';
    galaxyRoot.scale.setScalar(20);
    scene.add(galaxyRoot);
    galaxy = buildGalaxy({ THREE, ASTRO, mobile: initialMobile, root: galaxyRoot, ownGeometry, ownMaterial });

    const solarRoot = new THREE.Group();
    solarRoot.name = 'journey-solar-system';
    solarRoot.position.set(...ARM);
    solarRoot.rotation.set(-1.02, 0, -.28);
    solarRoot.scale.setScalar(SOLAR_SCALE);
    scene.add(solarRoot);
    const model = { root: solarRoot, parts: [] };
    const sphereCache = new Map();
    const sphere = (detail = 'large') => {
      if (!sphereCache.has(detail)) {
        const segments = detail === 'large' ? (initialMobile ? 56 : 80) : 32;
        sphereCache.set(detail, ownGeometry(new ASTRO.SphereGeometry(1, segments, Math.round(segments * .67))));
      }
      return sphereCache.get(detail);
    };
    const standard = options => ownMaterial(new THREE.MeshStandardMaterial({ metalness: 0, roughness: 1, ...options }));
    const basic = options => ownMaterial(new THREE.MeshBasicMaterial(options));
    // The journey is already assembled. Store just its native motion records;
    // no scatter, explosion, fragment assembly or page-scene helper is involved.
    function part(targetModel, node, { motion, kind = 'body', delay = 0 } = {}) {
      const entry = {
        node, motion, kind, delay, basePosition: node.position.clone(),
        baseRotation: node.rotation.clone(), baseScale: node.scale.clone()
      };
      targetModel.parts.push(entry);
      return entry;
    }
    function orbitLine(parent, a, b, { color = '#8a9eae', opacity = .2, width = .004, focus = 0 } = {}) {
      const count = initialMobile ? 160 : 224;
      const positions = new Float32Array((count + 1) * 6), indices = [];
      for (let i = 0; i <= count; i++) {
        const angle = i / count * TAU, x = Math.cos(angle), y = Math.sin(angle);
        for (let side = 0; side < 2; side++) {
          const half = (side - .5) * width;
          const offset = (i * 2 + side) * 3;
          positions[offset] = x * (a + half) + focus;
          positions[offset + 1] = y * (b + half);
        }
        if (i < count) {
          const n = i * 2;
          indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
        }
      }
      const geometry = ownGeometry(new THREE.BufferGeometry());
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setIndex(indices); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
      const material = basic({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geometry, material);
      parent.add(mesh);
      return mesh;
    }
    // These two compatibility hooks are deliberately local and resource-owned.
    // The current solar factory creates its own halo and rocky point cloud.
    function atmosphere(parent, radius, color, strength) {
      const material = basic({ color, transparent: true, opacity: strength, depthWrite: false, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(sphere('small'), material);
      mesh.scale.setScalar(radius); parent.add(mesh); return mesh;
    }
    function pointCloud(parent, count, seed, build, { opacity = .8, size: pointSize = 1 } = {}) {
      const random = randomFrom(seed), positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3), sizes = new Float32Array(count);
      const color = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const point = build(i, random);
        positions.set(point.position, i * 3); color.set(point.color || '#bed0e5');
        colors.set([color.r, color.g, color.b], i * 3); sizes[i] = (point.size || 1) * pointSize;
      }
      return makePoints(parent, positions, colors, sizes, opacity);
    }
    buildSolarSystem({
      THREE, ASTRO, mobile: initialMobile, model, maps, sphere, standard, basic,
      ownGeometry, ownMaterial, part, orbitLine, atmosphere, pointCloud, randomFrom, TAU
    });
    if (model.solar?.planets?.length !== 8) throw new Error('Cosmic journey requires eight solar planets');
    const solarEarth = model.solar.planets.find(planet => planet.node.name === 'solar-earth')?.node;
    if (!solarEarth) throw new Error('Cosmic journey solar Earth missing');
    const earthAxial = solarEarth.parent;
    const solarMaterials = new Set();
    solarRoot.traverse(node => {
      if (node.geometry) ownGeometry(node.geometry);
      if (node.material) {
        const list = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of list) { ownMaterial(material); solarMaterials.add(material); }
      }
    });
    const orbitMaterials = new Set(model.parts.filter(entry => entry.kind === 'orbit').map(entry => entry.node.material));
    // Ease the luminous solar disk out before it crosses the caption-safe area.
    const solarEmitter = model.solar.sun.parent.children;
    const emitterMaterials = new Set(solarEmitter.map(node => node.material));
    const earthMaterials = new Set();
    earthAxial.traverse(node => {
      for (const material of node.material ? (Array.isArray(node.material) ? node.material : [node.material]) : []) earthMaterials.add(material);
    });

    const earthRoot = new THREE.Group();
    earthRoot.name = 'journey-high-detail-earth';
    scene.add(earthRoot);
    earth = buildEarth({ THREE, ASTRO, mobile: initialMobile, root: earthRoot, maps, ownGeometry, ownMaterial });
    if (!earth?.globe || !earth?.clouds || !earth?.moon) throw new Error('Cosmic journey shared Earth incomplete');

    function makePoints(parent, positions, colors, sizes, opacity) {
      const geometry = ownGeometry(new THREE.BufferGeometry());
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('aTint', new THREE.BufferAttribute(colors, 3));
      geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geometry.computeBoundingSphere();
      const material = ownMaterial(new THREE.ShaderMaterial({
        uniforms: { uDpr: { value: 1 }, uOpacity: { value: opacity } },
        vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      }));
      const points = new THREE.Points(geometry, material);
      parent.add(points);
      return points;
    }
    const skyCount = initialMobile ? 1100 : 1900;
    const random = randomFrom(80631);
    const skyPositions = new Float32Array(skyCount * 3), skyColors = new Float32Array(skyCount * 3);
    const skySizes = new Float32Array(skyCount);
    const starPalette = ['#a9c7e9', '#d2dce7', '#e8d4b5', '#819fc9'].map(color => new THREE.Color(color));
    for (let i = 0; i < skyCount; i++) {
      const z = random() * 2 - 1, angle = random() * TAU, radius = 650 + random() * 260;
      const ring = Math.sqrt(1 - z * z), color = starPalette[i % starPalette.length];
      skyPositions.set([Math.cos(angle) * ring * radius, z * radius, Math.sin(angle) * ring * radius], i * 3);
      const shade = .43 + random() * .57;
      skyColors.set([color.r * shade, color.g * shade, color.b * shade], i * 3);
      skySizes[i] = .78 + random() ** 3 * 1.85;
    }
    sky = makePoints(scene, skyPositions, skyColors, skySizes, .72);
    sky.name = 'journey-distant-stars';

    const flightRoot = new THREE.Group();
    flightRoot.name = 'journey-hyperspace-tunnel';
    scene.add(flightRoot);
    const warp = buildWarpTunnel({ THREE, mobile: initialMobile, root: flightRoot, ownGeometry, ownMaterial });
    const flightCount = warp.pointCount, trailCount = warp.trailCount;

    const earthPosition = new THREE.Vector3(), earthReference = new THREE.Vector3();
    const earthScale = new THREE.Vector3(), followOffset = new THREE.Vector3(), target = new THREE.Vector3();
    const earthQuaternion = earthRoot.quaternion.clone();
    const globeQuaternion = earthRoot.quaternion.clone();
    const inverseRoot = earthRoot.quaternion.clone();
    // Read the geometry's actual UV meridian rather than assume that both
    // factories use the same baked sphere rotation (the detailed one may not).
    function meridian(geometry) {
      const uv = geometry.getAttribute('uv'), positions = geometry.getAttribute('position');
      let best = 0, error = Infinity;
      for (let i = 0; i < uv.count; i++) {
        const distance = (uv.getX(i) - .5) ** 2 + (uv.getY(i) - .5) ** 2;
        if (distance < error) { error = distance; best = i; }
      }
      return new THREE.Vector3(positions.getX(best), 0, positions.getZ(best)).normalize();
    }
    const meridianCorrection = earthRoot.quaternion.clone().setFromUnitVectors(
      meridian(earth.globe.geometry), meridian(solarEarth.geometry)
    );
    const solarClouds = earthAxial.children.find(node => node.name === 'solar-earth-clouds');
    let earthRadius = .072 * SOLAR_SCALE;

    function updateMotions(time) {
      for (const entry of model.parts) {
        if (entry.motion) entry.motion(time, entry);
        entry.node.position.copy(entry.basePosition);
        entry.node.rotation.copy(entry.baseRotation);
        entry.node.scale.copy(entry.baseScale);
      }
      solarRoot.updateMatrixWorld(true);
      solarEarth.getWorldPosition(earthPosition);
      solarEarth.getWorldScale(earthScale);
      earthRadius = earthScale.x;
    }
    updateMotions(10);
    earthReference.copy(earthPosition);

    function configureFlight() {
      const aspect = size.width / size.height;
      const wideFit = Math.max(1, .91 / aspect);
      const solarFit = Math.max(1, .83 / aspect);
      const nearFit = Math.max(1, .70 / aspect);
      const rightSpace = Math.min(1, aspect / .95);
      const armPoint = (x, y, z, fit = 1) => [ARM[0] + x * fit, ARM[1] + y * fit, ARM[2] + z * fit];
      const earthPoint = (x, y, z, fit = 1) => [earthReference.x + x * fit, earthReference.y + y * fit, earthReference.z + z * fit];
      sampleCamera = flightSpline([
        [0, [12, 145 * wideFit, 245 * wideFit]],
        [1.05, [26, 140 * wideFit, 237 * wideFit]],
        [1.8, [35, 130 * wideFit, 215 * wideFit]],
        [2.08, [37, 115 * wideFit, 190 * wideFit]],
        [2.88, armPoint(1, 22, 44, solarFit)],
        [3.38, armPoint(2, 20.5, 42, solarFit)],
        [4.45, armPoint(2.5, 19.7, 40.8, solarFit)],
        [5.33, earthPoint(.8, 6.8, 16.8, nearFit)],
        [5.95, earthPoint(.34, 2.6, 6.6, nearFit)],
        [6.45, earthPoint(.20, 1.0, 2.7, nearFit)],
        [HANDOFF, earthPoint(.14, .36, 1.45, nearFit)],
        [7.35, earthPoint(.11, .19, 1.08, nearFit)],
        [8.1, earthPoint(.09, .13, .98, nearFit)],
        [8.55, earthPoint(.08, .12, .96, nearFit)],
        [DURATION, earthPoint(.08, .12, .96, nearFit)]
      ]);
      sampleTarget = flightSpline([
        [0, [0, 0, 0]], [1.05, [12, 0, 7]], [1.8, ARM],
        [2.88, ARM], [3.38, ARM], [4.45, ARM],
        [5.33, earthPoint(0, 0, 0)], [5.95, earthPoint(-.09 * rightSpace, -.04, 0)],
        [HANDOFF, earthPoint(0, 0, 0)], [7.35, earthPoint(-.02 * rightSpace, 0, 0)],
        [8.1, earthPoint(-.08 * rightSpace, .01, 0)],
        [8.55, earthPoint(-.28 * rightSpace, .015, 0)],
        [DURATION, earthPoint(-.28 * rightSpace, .015, 0)]
      ]);
      camera.fov = aspect < .8 ? 54 : 48;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    function resize() {
      if (state.disposed) return;
      size.width = Math.max(1, Math.floor(Number(globalThis.innerWidth) || 1));
      size.height = Math.max(1, Math.floor(Number(globalThis.innerHeight) || 1));
      size.mobile = size.width <= 760;
      const budget = size.mobile ? 760000 : 1500000;
      const requested = Number(globalThis.devicePixelRatio) || 1;
      size.pixelRatio = Math.min(Math.max(.1, requested), size.mobile ? 1.15 : 1.25, Math.sqrt(budget / (size.width * size.height)));
      size.pixels = Math.floor(size.width * size.pixelRatio) * Math.floor(size.height * size.pixelRatio);
      renderer.setPixelRatio(size.pixelRatio);
      renderer.setSize(size.width, size.height, false);
      configureFlight();
    }

    function render(seconds) {
      if (state.disposed || !ready) return;
      if (renderer.getContext().isContextLost()) throw new Error('Cosmic journey WebGL context lost');
      const input = Number(seconds);
      const time = Number.isNaN(input) ? 0 : clamp(input, 0, DURATION);
      state.time = time;
      state.progress = time / DURATION;
      const settling = smooth(7.65, 8.6, time);
      const motionTime = 11.05 * (time / 8.6 * (1 - settling) + settling);
      updateMotions(motionTime);
      state.warpPower = warpEnvelope(time);
      const warpMotion = sampleWarp(time);
      state.warpDistance = warpMotion.distance;
      state.warpSpeed = warpMotion.speed;
      state.flash = .09 * smooth(2.83, 2.98, time) * (1 - smooth(2.98, 3.18, time));
      state.galaxyOpacity = 1 - smooth(2.02, 2.75, time);
      state.solarOpacity = smooth(2.82, 3.13, time) * (1 - smooth(7.22, 7.9, time));
      state.earthOpacity = smooth(6.66, 7.22, time);
      state.flightOpacity = state.warpPower;
      galaxyRoot.visible = state.galaxyOpacity > .0001;
      if (galaxyRoot.visible) galaxy.update(time, state.galaxyOpacity, size.pixelRatio, 1);

      model.updateSolar(motionTime, 1, size.pixelRatio, size.width);
      state.orbitOpacity = 1 - .67 * smooth(SOLAR_DEPARTURE, 5.82, time);
      const emitterOpacity = 1 - smooth(4.7, 5.72, time);
      for (const node of solarEmitter) node.visible = emitterOpacity > .001;
      for (const material of solarMaterials) {
        let opacity = state.solarOpacity;
        if (earthMaterials.has(material)) opacity = 1 - state.earthOpacity;
        else if (orbitMaterials.has(material)) opacity *= state.orbitOpacity;
        else if (emitterMaterials.has(material)) opacity *= emitterOpacity;
        if (material.uniforms?.uOpacity) {
          material.uniforms.uOpacity.value *= opacity;
          material.opacity = opacity;
        } else material.opacity *= opacity;
      }
      solarRoot.visible = state.solarOpacity > .0001;
      earthAxial.visible = state.earthOpacity < 1;
      model.sunLight.intensity = model.sunIntensity * SOLAR_SCALE * SOLAR_SCALE * (1 - smooth(6.4, 7.4, time) * .96);
      model.sunLight.visible = state.solarOpacity > .0001;
      earthKey.intensity = smooth(6.51, 7.22, time) * 2.8;

      earthRoot.visible = state.earthOpacity > 0;
      if (earthRoot.visible) {
        earthRoot.position.copy(earthPosition);
        earthRoot.scale.setScalar(earthRadius / earth.radius);
        earth.update(motionTime, state.earthOpacity, size.pixelRatio);
        // Align the high-detail albedo to the old globe's complete world rotation.
        // Also works if the shared factory nests its globe under an axial group.
        earthRoot.updateMatrixWorld(true);
        solarEarth.getWorldQuaternion(earthQuaternion);
        earth.globe.getWorldQuaternion(globeQuaternion);
        inverseRoot.copy(earthRoot.quaternion).invert();
        globeQuaternion.premultiply(inverseRoot).invert();
        earthRoot.quaternion.copy(earthQuaternion).multiply(meridianCorrection).multiply(globeQuaternion);
        if (solarClouds) {
          solarClouds.getWorldQuaternion(globeQuaternion);
          inverseRoot.copy(earthRoot.quaternion).invert();
          earth.clouds.quaternion.copy(inverseRoot).multiply(globeQuaternion).multiply(meridianCorrection);
        }
        const moonAlpha = smooth(7.22, 7.78, time);
        earth.moon.visible = moonAlpha > .001;
        earth.moon.material.opacity *= moonAlpha;
        earth.moon.material.depthWrite = moonAlpha >= .999;
      }

      sampleCamera(time, camera.position);
      sampleTarget(time, target);
      followOffset.copy(earthPosition).sub(earthReference).multiplyScalar(smooth(SOLAR_DEPARTURE, 5.33, time));
      camera.position.add(followOffset);
      target.add(followOffset);
      const near = .002 + .198 * (1 - smooth(5.33, 6.89, time));
      const fov = (size.width / size.height < .8 ? 54 : 48) + state.warpPower * 9;
      if (Math.abs(camera.near - near) > .00001 || Math.abs(camera.fov - fov) > .001) { camera.near = near; camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
      flightRoot.position.copy(camera.position);
      flightRoot.quaternion.copy(camera.quaternion);
      warp.update(time, state.warpPower, size.pixelRatio, state.warpDistance, state.warpPower);
      sky.material.uniforms.uDpr.value = size.pixelRatio;
      sky.material.uniforms.uOpacity.value = .72 - smooth(7.65, DURATION, time) * .25;
      renderer.render(scene, camera);

      let phaseIndex = 0;
      while (phaseIndex < PHASES.length - 1 && time >= PHASES[phaseIndex].end) phaseIndex++;
      const phase = PHASES[phaseIndex];
      state.phase = phase.phase;
      onPhase({ phase: phase.phase, title: phase.title, subtitle: phase.subtitle, progress: state.progress, flash: state.flash, warp: state.warpPower });
    }

    function getState() {
      return {
        time: state.time, phase: state.phase, progress: state.progress, duration: DURATION,
        renderer: 'webgl', disposed: state.disposed,
        camera: { position: camera.position.toArray(), target: target.toArray(), fov: camera.fov },
        objects: {
          stars: galaxy.starCount + skyCount + flightCount,
          galaxyStars: galaxy.starCount, galaxyDust: galaxy.dustCount,
          backgroundStars: skyCount, flightStars: flightCount, trails: trailCount, planets: 8
        },
        earth: { position: earthPosition.toArray(), radius: earthRadius, handoff: state.time >= HANDOFF, handoffTime: HANDOFF },
        opacity: { galaxy: state.galaxyOpacity, solar: state.solarOpacity, earth: state.earthOpacity, orbits: state.orbitOpacity, flight: state.flightOpacity },
        warp: { power: state.warpPower, distance: state.warpDistance, speed: state.warpSpeed, flash: state.flash },
        warmed: state.warmed, warmupMs: state.warmupMs,
        size: { ...size },
        resources: { geometries: geometries.size, materials: materials.size, textures: textures.size },
        render: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures },
        cameraPath: 'single-warp-gentle-approach', galaxyExtent: galaxy.extent * 20,
        solarExtent: model.solar.extent * SOLAR_SCALE
      };
    }

    resize();
    ready = true;
    const warmupStart = performance.now();
    galaxyRoot.visible = solarRoot.visible = earthRoot.visible = true;
    galaxy.update(0, 1, size.pixelRatio, 1); model.updateSolar(0, 1, size.pixelRatio, size.width); earth.update(0, 1, size.pixelRatio);
    warp.update(0, 1, size.pixelRatio, 0, 1);
    if (typeof renderer.compileAsync === 'function') await renderer.compileAsync(scene, camera);
    for (const sample of [0, 3.7, 7.85, 2.37, 6.45, 0]) {
      render(sample);
      await new Promise(resolve => typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 0));
    }
    state.warmed = true; state.warmupMs = performance.now() - warmupStart;
    return { duration: DURATION, render, resize, dispose, getState };
  } catch (error) {
    dispose();
    throw error;
  }
}
