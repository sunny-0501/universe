import * as THREE from './vendor/three.module.js';
import * as ASTRO from './astronomy-primitives.mjs';
import {buildSaturnRings} from './saturn-rings.mjs';
import {buildSolarSystem} from './solar-system.mjs';
import {buildGalaxy,buildEarth,sampleLunarOrbit} from './cosmic-bodies.mjs';

// The DOM owns the composition and page fades. This renderer owns only its canvas.
const TAU = Math.PI * 2;
const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, n) => { const t = clamp((n - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const scenes = { home: 'saturn', blog: 'moon', post: 'moon', doc: 'moon', write: 'moon', projects: 'orbits', about: 'nebula', contact: 'signals' };
const ids = ['saturn', 'moon', 'orbits', 'nebula', 'signals'];
const interactive = 'a,button,input,textarea,select,summary,[role="button"],[contenteditable]:not([contenteditable="false"]),[data-copy]';
const RING_IN = 1.13, RING_OUT = 2.09;
const sceneScale = id => id === 'moon' ? .25 : id === 'signals' ? .25 : id === 'orbits' ? .073 : id === 'nebula' ? .071 : .2153;

function randomFrom(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
    n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n;
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}
function canvasSurface(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
function setData(host, key, value) {
  const text = String(value); if (host.dataset[key] !== text) host.dataset[key] = text;
}
function excluded(target) { return Boolean(target?.closest?.(interactive)); }

const POINT_VERTEX = `
attribute float aSize;
attribute float aSeed;
attribute vec3 aColor;
uniform float uTime, uDpr, uOpacity, uAssembly, uInspect, uSky, uAspect, uSize;
varying vec3 vColor;
varying float vAlpha, vSeed, vStarSize;
void main() {
  vec3 p = position;
  if (uSky > .5) {
    p.xy *= vec2(uAspect, 1.) * (12. - p.z) * .325;
    p.xy += vec2(sin(uTime * .018 + aSeed * 6.28), cos(uTime * .013 + aSeed * 9.)) * .012;
  } else {
    float spin = uTime * .022;
    p.xz = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * p.xz;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mv;
  float requested = aSize * uDpr * uSize * clamp(12. / -mv.z, .45, 2.1);
  gl_PointSize = clamp(requested, 1., 22. * uDpr);
  vColor = aColor;
  vSeed = aSeed;
  vStarSize = aSize;
  // Space has no atmospheric scintillation: only the faintest slow variation.
  float shimmer = uSky > .5 ? .97 + .03 * sin(uTime * .16 + aSeed * 37.) : .83 + .17 * sin(uTime * .21 + aSeed * 37.);
  vAlpha = uOpacity * shimmer * min(1., requested * requested);
  if (uSky < .5) vAlpha *= smoothstep(0., .15, uAssembly);
}`;
const POINT_FRAGMENT = `
varying vec3 vColor;
varying float vAlpha, vSeed, vStarSize;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  float r = length(p);
  if (r > 1.) discard;
  float core = exp(-r * r * 14.);
  float halo = exp(-r * r * 4.5) * .22;
  float bright = smoothstep(2.8, 4.8, vStarSize);
  float diffraction = (exp(-abs(p.x) * 42.) + exp(-abs(p.y) * 42.)) * exp(-r * 4.8) * bright * .11;
  float profile = (core + halo + diffraction) * (1. - smoothstep(.64, 1., r));
  vec3 color = mix(vColor, vec3(1., .97, .91), core * .20);
  gl_FragColor = vec4(color, profile * vAlpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const ATMOSPHERE_VERTEX = `
varying vec3 vNormal, vView, vWorldNormal;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vNormal = normalize(normalMatrix * normal);
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const ATMOSPHERE_FRAGMENT = `
uniform vec3 uColor, uSun;
uniform float uStrength;
varying vec3 vNormal, vView, vWorldNormal;
void main() {
  vec3 normal = normalize(vNormal), view = normalize(vView);
  float mu = max(0., dot(normal, view));
  float sun = dot(normalize(vWorldNormal), normalize(uSun));
  float day = smoothstep(-.20, .55, sun);
  // A narrow optical rim over a much fainter forward-scattering veil.
  float opticalDepth = exp(-mu * 10.5) * (1. - exp(-mu * 58.));
  float veil = pow(1. - mu, 4.5) * .14;
  float twilight = exp(-sun * sun * 42.) * (1. - smoothstep(.05, .58, mu));
  vec3 scattering = mix(uColor, vec3(1., .54, .25), twilight * .34);
  gl_FragColor = vec4(scattering, (opticalDepth + veil) * uStrength * (.045 + .955 * day));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const ORBIT_VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`;
const ORBIT_FRAGMENT = `
uniform vec3 uColor;
uniform float uTime, uPhase, uOpacity;
varying vec2 vUv;
void main() {
  float head = fract(vUv.x - uTime * .065 + uPhase);
  float pulse = pow(max(0., 1. - head), 38.);
  float edge = smoothstep(0., .25, vUv.y) * (1. - smoothstep(.75, 1., vUv.y));
  gl_FragColor = vec4(uColor * (1. + pulse * .7), edge * uOpacity * (.3 + pulse));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// A cached, textured software globe is used only when WebGL or a local image fails.
function makeCanvasFallback(canvas, images, mobile) {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return { draw() {}, dispose() {} };
  const random = randomFrom(46293), plates = new Map(), pixels = new Map();
  const stars = Array.from({ length: mobile ? 92 : 180 }, (_, i) => ({ x: random(), y: random(), r: .4 + random() * (i < 10 ? 1.2 : .45), a: .16 + random() * .43, depth: 1 + random() * 2 }));
  function mapPixels(name) {
    if (pixels.has(name)) return pixels.get(name);
    const image = images[name];
    if (!image) { pixels.set(name, null); return null; }
    try {
      const w = Math.min(image.width, 1024), h = Math.max(1, Math.round(image.height * w / image.width));
      const c = canvasSurface(w, h), context = c.getContext('2d');
      context.drawImage(image, 0, 0, w, h);
      const map = { width: w, height: h, data: context.getImageData(0, 0, w, h).data };
      pixels.set(name, map); return map;
    } catch { pixels.set(name, null); return null; }
  }
  function plate(kind) {
    if (plates.has(kind)) return plates.get(kind);
    const c = canvasSurface(mobile ? 320 : 480, mobile ? 320 : 480), context = c.getContext('2d');
    const map = mapPixels(kind === 'signals' ? 'earth' : kind), n = c.width;
    const image = context.createImageData(n, n), light = [-.70, .40, .59];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const nx = (x + .5) / n * 2 - 1, ny = 1 - (y + .5) / n * 2, d = nx * nx + ny * ny;
      if (d >= 1) continue;
      const z = Math.sqrt(1 - d), u = ((Math.atan2(z, -nx) / TAU + (kind === 'moon' ? .20 : .5)) % 1 + 1) % 1;
      const v = .5 - Math.asin(ny) / Math.PI;
      const at = map ? (Math.min(map.height - 1, Math.floor(v * map.height)) * map.width + Math.floor(u * map.width)) * 4 : 0;
      const diffuse = Math.max(0, nx * light[0] + ny * light[1] + z * light[2]);
      const shade = .035 + diffuse * 1.18, rim = (1 - z) ** 5 * .15, out = (y * n + x) * 4;
      const base = kind === 'saturn' ? [194, 170, 132] : kind === 'signals' ? [62, 114, 157] : [170, 170, 166];
      image.data[out] = (map ? map.data[at] : base[0]) * shade + rim * 57;
      image.data[out + 1] = (map ? map.data[at + 1] : base[1]) * shade + rim * 97;
      image.data[out + 2] = (map ? map.data[at + 2] : base[2]) * shade + rim * 151;
      image.data[out + 3] = smooth(1, .986, d) * 255;
    }
    context.putImageData(image, 0, 0); plates.set(kind, c); return c;
  }
  function ring(radius, front, assembly, inspect, time) {
    const map = mapPixels('ring');
    ctx.lineWidth = radius * (RING_OUT - RING_IN) / 165 + .4;
    for (let i = 0; i < 165; i++) {
      const u = i / 164, rr = lerp(RING_IN, RING_OUT, u) * radius;
      const at = map ? (Math.floor(map.height / 2) * map.width + Math.min(map.width - 1, Math.floor(u * map.width))) * 4 : 0;
      if (u > .68 && u < .715) continue;
      const rgb = map ? [map.data[at], map.data[at + 1], map.data[at + 2]] : [176, 162, 139];
      ctx.strokeStyle = `rgba(${Math.min(255, rgb[0] * 1.5)},${Math.min(255, rgb[1] * 1.5)},${Math.min(255, rgb[2] * 1.5)},${(map ? map.data[at + 3] / 255 : .65) * .86})`;
      for (let s = 0; s < 4; s++) {
        const a = (front ? 0 : Math.PI) + s * Math.PI / 4, offset = 0;
        ctx.save(); ctx.translate(Math.cos(a + .39) * radius * offset, Math.sin(a + .39) * radius * offset * .7);
        ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * (.43 + Math.sin(time * .05) * .025), 0, a, a + Math.PI / 4 - .002); ctx.stroke(); ctx.restore();
      }
    }
  }
  return {
    draw(state, models, currentScene) {
      const { width, height, pixelRatio: dpr, time, pointer, layout, inspect, rotation, zoom } = state;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
      for (const star of stars) {
        ctx.globalAlpha = star.a; ctx.fillStyle = '#b6cde5'; ctx.beginPath();
        ctx.arc(star.x * width + pointer.x * star.depth * 2.5, star.y * height + pointer.y * star.depth * 2, star.r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (!layout.visible) return;
      for (const model of models.values()) {
        if (!model.active || model.assembly < .005) continue;
        const a=clamp(model.assembly),view=model.id===currentScene?{yaw:rotation.yaw,zoom}:model.view;
        const r=layout.width*(model.id==='moon'||model.id==='signals'?.25:model.id==='nebula'?.16:.215)*view.zoom;
        ctx.save();ctx.globalAlpha=a;ctx.translate(layout.cx+model.travel.x*layout.width,layout.cy-model.travel.y*layout.width);ctx.rotate((model.id==='saturn'?-.30:-.14)+view.yaw*.12);
        const lunar=model.id==='signals'?sampleLunarOrbit(time):null;
        const lunarPerspective=lunar?1/(1-lunar.z*r*2*Math.tan(Math.PI/10)/height):1;
        const lunarRadius=r*.205*lunarPerspective;
        const drawLunar=()=>ctx.drawImage(plate('moon'),lunar.x*r*lunarPerspective-lunarRadius,-lunar.y*r*lunarPerspective-lunarRadius,lunarRadius*2,lunarRadius*2);
        if(lunar&&lunar.z<0)drawLunar();
        if (model.id === 'saturn') ring(r, false, a, inspect, time);
        if (['saturn', 'moon', 'signals'].includes(model.id)) {
          const size=r,drift=0;
          ctx.drawImage(plate(model.id), -size + drift, -size, size * 2, size * 2 * (model.id === 'saturn' ? .916 : 1));
          if (model.id === 'saturn') ring(r, true, a, inspect, time);
        }
        if(lunar&&lunar.z>=0)drawLunar();
        if (model.id === 'orbits') {
          const unit=layout.width*.073*zoom,radii=[1.12,1.47,1.82,2.2,2.87,3.55,4.18,4.78],sizes=[.035,.06,.067,.048,.205,.17,.105,.1],colors=['#a69b8c','#d1ac74','#659bc2','#bc7254','#c4a57b','#cbb38c','#83bfc2','#527dc2'];
          ctx.strokeStyle='#8099b433';ctx.lineWidth=.65;
          radii.forEach((radius,j)=>{
            const rr=radius*unit,angle=[.6,2.7,4.4,5.6,1.2,3.6,5.,2.3][j]+time*.09/(1+j*.6);
            ctx.beginPath();ctx.ellipse(0,0,rr,rr*.52,0,0,TAU);ctx.stroke();
            const x=Math.cos(angle)*rr,y=Math.sin(angle)*rr*.52,pr=Math.max(1.5,unit*sizes[j]),glow=ctx.createRadialGradient(x-pr*.25,y-pr*.3,0,x,y,pr);
            glow.addColorStop(0,colors[j]);glow.addColorStop(1,'#11141e');ctx.fillStyle=glow;ctx.beginPath();ctx.arc(x,y,pr*a,0,TAU);ctx.fill();
          });
          const sr=unit*.78,corona=ctx.createRadialGradient(0,0,sr*.85,0,0,sr*1.85);
          corona.addColorStop(0,'#ffc65f85');corona.addColorStop(.25,'#ed8a242b');corona.addColorStop(1,'#e9690000');ctx.fillStyle=corona;ctx.beginPath();ctx.arc(0,0,sr*1.85*a,0,TAU);ctx.fill();
          const solar=ctx.createRadialGradient(-sr*.18,-sr*.2,0,0,0,sr);solar.addColorStop(0,'#fff2ae');solar.addColorStop(.63,'#ffc24f');solar.addColorStop(1,'#d77720');ctx.fillStyle=solar;ctx.beginPath();ctx.arc(0,0,sr*a,0,TAU);ctx.fill();
        }
        if (model.id === 'moon') {
          ctx.strokeStyle='#88bfe747';ctx.lineWidth=.7;
          for(let j=0;j<3;j++){const rr=r*(1.25+j*.23),phase=time*(.12-j*.013)+j*2.4;ctx.beginPath();ctx.ellipse(0,0,rr,rr*(.45+j*.07),j*.15,0,TAU*a);ctx.stroke();ctx.fillStyle='#a9cde1';ctx.beginPath();ctx.arc(Math.cos(phase)*rr,Math.sin(phase)*rr*.5,r*.025,0,TAU);ctx.fill();}
        }
        if (model.id === 'nebula') {
          const rnd = randomFrom(4399);
          for (let j = 0; j < (mobile ? 680 : 1500); j++) {
            const distance = rnd() ** .65 * r * 2, angle = distance / r * 3.8 + j % 3 * TAU / 3 + (rnd() - .5) * .6 + time * .025;
            const scatter = (1 - a) * r * (rnd() - .5);
            ctx.globalAlpha=(.2+rnd()*.6)*a;ctx.fillStyle=j%9===0?'#e7c79a':'#a6bce4';ctx.beginPath();
            ctx.arc(Math.cos(angle) * distance + scatter, Math.sin(angle) * distance * .52 + scatter * .6, j % 47 === 0 ? 1.8 : .7, 0, TAU); ctx.fill();
          }
        }
        ctx.restore(); ctx.globalAlpha = 1;
      }
    },
    dispose() { plates.clear(); pixels.clear(); }
  };
}

/** A persistent Three r180 observatory. All images resolve beside this module. */
export async function createObservatory(host, { paused = false } = {}) {
  if (!host?.appendChild) throw new TypeError('An observatory host is required');
  let disposed = false, userPaused = Boolean(paused), ready = false, raf = 0, lastTick = 0;
  let renderer = null, fallback = null, canvas = null, world = null, camera = null, stage = null;
  let anchor = null, anchorDirty = true, resizeObserver = null, job = null, textureReady = false;
  let page = document.body.dataset.page || 'home', currentScene = scenes[page] || 'moon';
  let frameCount = 0, resolutionScale = 1, sampleFrames = 0, slowFrames = 0, renderAverage = 0;
  let pointerDown = null, held = false, explicitInspect = false, inspectVelocity = 0, resetting = false;
  let dragVelocityX = 0, dragVelocityY = 0;
  const mobile = window.innerWidth <= 760;
  const qualityBase = mobile ? 'mobile' : 'high';
  const state = {
    width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight), pixelRatio: 1, time: 0,
    phase: 'revealing', progress: 0, inspect: 0, zoom: 1, targetZoom: 1,
    pointer: { x: 0, y: 0, targetX: 0, targetY: 0 },
    rotation: { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0 },
    layout: { cx: 0, cy: 0, width: 1, height: 1, visible: false },
    targetLayout: { cx: 0, cy: 0, width: 1, height: 1, visible: false }
  };
  const geometryCache = new Map(), geometries = new Set(), materials = new Set(), textures = new Set();
  const images = {}, maps = {}, models = new Map(), skyLayers = [], pointMaterials = [], orbitMaterials = [], cleanups = [];
  const anchorStyles = new Map();
  for (const id of ids) models.set(id, { id, root: null, parts: [], cores: [], assemblies: [], active: false, assembly: 0, base: [0, 0, 0], travel: {x:0,y:0,z:0,scale:1}, view: {yaw:0,pitch:0,zoom:1} });
  const originalStyle = { position: host.style.position, inset: host.style.inset, pointerEvents: host.style.pointerEvents };
  const originalData = new Map(['scene', 'phase', 'renderer', 'loadState', 'activity'].map(key => [key, host.dataset[key]]));
  const hiddenFallbacks = Array.from(host.querySelectorAll('.world-fallback')).map(node => [node, node.hidden, node.style.display]);
  host.style.position = 'fixed'; host.style.inset = '0'; host.style.pointerEvents = 'none';
  for (const [node] of hiddenFallbacks) { node.hidden = true; node.style.display = 'none'; }
  setData(host, 'scene', currentScene); setData(host, 'phase', 'revealing'); setData(host, 'loadState', 'loading');

  function listen(node, type, handler, options) {
    node.addEventListener(type, handler, options); cleanups.push(() => node.removeEventListener(type, handler, options));
  }
  function newCanvas() {
    const c = document.createElement('canvas'); c.className = 'astronomy-canvas'; c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none;';
    host.appendChild(c); return c;
  }
  function ownGeometry(g) { geometries.add(g); return g; }
  function ownMaterial(m) { materials.add(m); return m; }
  function cachedGeometry(key, create) {
    if (!geometryCache.has(key)) geometryCache.set(key, ownGeometry(create())); return geometryCache.get(key);
  }
  function sphere(detail = 'large') {
    return cachedGeometry(`sphere-${detail}`, () => new ASTRO.SphereGeometry(1, detail === 'large' ? (mobile ? 64 : 96) : detail === 'small' ? 32 : 20, detail === 'large' ? (mobile ? 48 : 64) : detail === 'small' ? 24 : 14));
  }
  function standard(options = {}) {
    return ownMaterial(new THREE.MeshStandardMaterial({ roughness: .98, metalness: 0, ...options }));
  }
  function basic(options = {}) { return ownMaterial(new THREE.MeshBasicMaterial(options)); }
  function part(model,node,{kind='body',motion}={}) {
    const entry={node,kind,basePosition:node.position.clone(),baseRotation:node.rotation.clone(),baseScale:node.scale.clone(),motion};
    model.parts.push(entry);return entry;
  }
  function rootFor(id, tilt) {
    const model = models.get(id); model.root = new THREE.Group(); model.base = tilt;
    model.root.rotation.set(...tilt); model.root.visible = false; stage.add(model.root); return model;
  }
  function atmosphere(parent, radius, color, strength) {
    const material = ownMaterial(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uSun: { value: new THREE.Vector3(-.65, .55, .74).normalize() } },
      vertexShader: ATMOSPHERE_VERTEX, fragmentShader: ATMOSPHERE_FRAGMENT
    }));
    const mesh = new THREE.Mesh(sphere('large'), material); mesh.scale.setScalar(radius); parent.add(mesh); return mesh;
  }
  function core(model, material, { radius = 1, squash = 1, spin = .018, tilt = 0 } = {}) {
    const shell = new THREE.Group(); shell.scale.set(radius, radius * squash, radius); shell.rotation.y = tilt; model.root.add(shell);
    const full = new THREE.Mesh(sphere(), material); shell.add(full);
    const entry={shell,full,spin,tilt};model.cores.push(entry);return entry;
  }
  function arcGeometry(a, b, start, length, width = .006, segments = mobile ? 100 : 160, focus = 0) {
    const positions = [], uv = [], indices = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments, angle = start + length * t, x = Math.cos(angle), y = Math.sin(angle);
      for (const edge of [-1, 1]) {
        positions.push(x * (a + edge * width / 2) + focus, y * (b + edge * width / 2), 0); uv.push(t, (edge + 1) / 2);
      }
      if (i < segments) { const n = i * 2; indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); }
    }
    const geometry = ownGeometry(new THREE.BufferGeometry()); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setIndex(indices); geometry.computeVertexNormals(); return geometry;
  }
  function orbitLine(parent, a, b, { color = '#83a8c8', opacity = .22, start = 0, length = TAU, width = .005, pulse = false, focus = 0, phase = 0 } = {}) {
    const material = pulse ? ownMaterial(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uPhase: { value: phase }, uOpacity: { value: opacity } },
      vertexShader: ORBIT_VERTEX, fragmentShader: ORBIT_FRAGMENT
    })) : basic({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    if (pulse) orbitMaterials.push(material);
    const mesh = new THREE.Mesh(arcGeometry(a, b, start, length, width, mobile ? 100 : 160, focus), material); parent.add(mesh); return mesh;
  }
  function satellite(model, { a, b = a, tilt = [0, 0, 0], phase = 0, speed = .09, radius = .04, color = '#d6cbb7', index = 0, pulse = false, craft = false }) {
    const plane = new THREE.Group(); plane.rotation.set(...tilt); model.root.add(plane);
    orbitLine(plane, a, b, { start: phase + .18, length: TAU * .62, opacity: pulse ? .52 : .14, width: .004, color: index % 2 ? '#ac9bc3' : '#7ea7c8', pulse, phase: index * .31 });
    if (!pulse) orbitLine(plane, a, b, { start: phase + TAU * .72, length: TAU * .21, opacity: .07, width: .003 });
    part(model, plane, { delay: .22 + index * .05, kind: 'orbit', scatter: [Math.cos(phase) * .65, Math.sin(phase) * .55, .5 - index * .4], inspect: [Math.cos(phase) * .16, Math.sin(phase) * .16, (index - 1) * .24], inspectTurn: [.10 * (index - 1), .08, .06 * (index - 1)] });
    const body = new THREE.Group(); plane.add(body);
    if (craft) {
      const hub = new THREE.Mesh(sphere('tiny'), standard({ color: '#cabda0', roughness: .68, metalness: .23 })); hub.scale.set(.044, .035, .035); body.add(hub);
      const g = cachedGeometry('solar-panels', () => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute([-.15, -.033, 0, -.052, -.033, 0, -.15, .033, 0, -.052, -.033, 0, -.052, .033, 0, -.15, .033, 0, .052, -.033, 0, .15, -.033, 0, .052, .033, 0, .15, -.033, 0, .15, .033, 0, .052, .033, 0], 3));
        geo.computeVertexNormals(); return geo;
      });
      body.add(new THREE.Mesh(g, standard({ color: '#4779a7', roughness: .68, metalness: .12, side: THREE.DoubleSide })));
    } else {
      const moon = new THREE.Mesh(sphere('tiny'), standard({ color, map: maps.moon, bumpMap: maps.moonBump, bumpScale: .018 })); moon.scale.setScalar(radius); body.add(moon);
    }
    const record = part(model, body, { delay: .16 + index * .055, kind: 'satellite', scatter: [Math.cos(phase) * .8, Math.sin(phase) * .7, .5], inspect: [Math.cos(phase) * .24, Math.sin(phase) * .24, .12 + index * .08], inspectTurn: [.15, .25, .1], motion(time, entry) {
      const angle = phase + time * speed; entry.basePosition.set(Math.cos(angle) * a, Math.sin(angle) * b, 0); entry.baseRotation.z = angle * .35;
    } });
    record.motion(0, record); return body;
  }
  function pointCloud(parent, count, seed, build, { opacity = .8, sky = false, size = 1, additive = true } = {}) {
    const random = randomFrom(seed), pos = new Float32Array(count * 3), colors = new Float32Array(count * 3), sizes = new Float32Array(count), seeds = new Float32Array(count);
    const color = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = build(i, random); pos.set(p.position, i * 3); color.set(p.color || '#a7c7ee'); colors.set([color.r, color.g, color.b], i * 3);
      sizes[i] = p.size || 1.5; seeds[i] = random();
    }
    const geometry = ownGeometry(new THREE.BufferGeometry());
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1)); geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const material = ownMaterial(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uTime: { value: 0 }, uDpr: { value: state.pixelRatio }, uOpacity: { value: opacity }, uAssembly: { value: 1 }, uInspect: { value: 0 }, uSky: { value: sky ? 1 : 0 }, uAspect: { value: state.width / state.height }, uSize: { value: size } },
      vertexShader: POINT_VERTEX, fragmentShader: POINT_FRAGMENT
    }));
    pointMaterials.push(material); const cloud = new THREE.Points(geometry, material); cloud.frustumCulled = false; parent.add(cloud); return cloud;
  }
  function makeSky() {
    for (let layer = 0; layer < 3; layer++) {
      const group = new THREE.Group(); world.add(group);
      pointCloud(group, mobile ? [68, 48, 32][layer] : [170, 124, 82][layer], 7543 + layer * 151, (i, random) => ({
        position: [random() * 2.18 - 1.09, random() * 2.18 - 1.09, -5 - layer * 7 - random() * 6],
        color: i % 23 === 0 ? '#edc394' : i % 9 === 0 ? '#93b9ed' : i % 7 === 0 ? '#d8e7fa' : '#a9bfd9',
        size: i < 2 ? 3.7 + random() * 1.8 : .65 + Math.pow(random(), 2.2) * 1.8
      }), { opacity: .57 - layer * .11, sky: true, additive: true });
      skyLayers.push(group);
    }
  }
  function makeSaturn() {
    const model = rootFor('saturn', [.49, -.13, -.30]);
    const material = standard({ color: '#fff1d9', map: maps.saturn, roughness: .97 });
    const globe = core(model, material, { squash: .916, spin: .022, tilt: .22 });
    const halo = atmosphere(globe.shell, 1.017, '#e5ba82', .19); model.assemblies.push({ node: halo, kind: 'atmosphere' });
    const inverse = globe.full.matrixWorld.clone(), sun = new THREE.Vector3(-.65, .55, .74).normalize();
    const ringInverse = model.root.matrixWorld.clone(), ringStrength = { value: 0 }, weatherTime = { value: 0 };
    material.onBeforeCompile = shader => {
      shader.uniforms.uRingInverse = { value: ringInverse }; shader.uniforms.uRingProfile = { value: maps.ring };
      shader.uniforms.uSunDirection = { value: sun }; shader.uniforms.uRingStrength = ringStrength;
      shader.uniforms.uWeatherTime = weatherTime;
      shader.vertexShader = `varying vec3 vGlobeWorld, vWeatherLocal;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWeatherLocal = position;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGlobeWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
      shader.fragmentShader = `
        varying vec3 vGlobeWorld, vWeatherLocal;
        uniform mat4 uRingInverse;
        uniform sampler2D uRingProfile;
        uniform vec3 uSunDirection;
        uniform float uRingStrength, uWeatherTime;
        float weatherHash(vec3 p) {
          p = fract(p * .3183099 + vec3(.173,.317,.491)); p *= 17.;
          return fract(p.x*p.y*p.z*(p.x+p.y+p.z));
        }
        float weatherNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(mix(weatherHash(i),weatherHash(i+vec3(1,0,0)),f.x),
            mix(weatherHash(i+vec3(0,1,0)),weatherHash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(weatherHash(i+vec3(0,0,1)),weatherHash(i+vec3(1,0,1)),f.x),
            mix(weatherHash(i+vec3(0,1,1)),weatherHash(i+vec3(1,1,1)),f.x),f.y),f.z);
        }
        ${shader.fragmentShader}`
        .replace('#include <map_fragment>', `
          #include <map_fragment>
          vec3 wp = normalize(vWeatherLocal);
          float latitude = wp.y, longitude = atan(wp.z, wp.x);
          float flow = uWeatherTime * .008 * (.45 + .55 * cos(latitude * 11.));
          vec3 samplePoint = vec3(cos(longitude + flow) * 9., latitude * 41., sin(longitude + flow) * 9.);
          float broad = weatherNoise(samplePoint);
          float fine = weatherNoise(samplePoint * 3.6 + vec3(broad * 2.4));
          float filaments = sin(latitude * 192. + broad * 3.8 + fine * .9);
          float detail = (broad - .5) * .11 + (fine - .5) * .044 + filaments * .018;
          // Muted six-sided polar jet, continuous across the longitude seam.
          float polarRadius = length(wp.xz);
          float jetRadius = .34 + .018 * cos(longitude * 6. + .17);
          float polarDelta = (polarRadius - jetRadius) * 69.;
          float polarJet = exp(-polarDelta * polarDelta) * smoothstep(.82,.95,latitude);
          float polarEye = (1. - smoothstep(.025,.10,polarRadius)) * smoothstep(.95,.99,latitude);
          diffuseColor.rgb *= 1. + detail - polarJet * .14 - polarEye * .13;
        `)
        .replace('#include <opaque_fragment>', `
        vec3 gp = (uRingInverse * vec4(vGlobeWorld, 1.)).xyz;
        vec3 gl = normalize((uRingInverse * vec4(uSunDirection, 0.)).xyz);
        float gt = -gp.y / (abs(gl.y) < .001 ? .001 : gl.y);
        vec3 hit = gp + gl * gt;
        float radius = length(hit.xz);
        float u = clamp((radius - 1.13) / .96, 0., 1.);
        float ringMask = smoothstep(1.13, 1.15, radius) * (1. - smoothstep(2.07, 2.09, radius));
        ringMask *= 1. - smoothstep(1.772, 1.781, radius) * (1. - smoothstep(1.805, 1.815, radius));
        float density = texture2D(uRingProfile, vec2(u, .5)).a * ringMask * step(.001, gt);
        outgoingLight *= 1. - density * uRingStrength;
        #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => 'observatory-saturn-weather-and-ring-r180-v2';
    buildSaturnRings({THREE,ASTRO,mobile,model,maps,ownGeometry,ownMaterial,standard,part,inverse,sun});
    model.updateShadow = () => {
      weatherTime.value = state.time;
      inverse.copy(globe.full.matrixWorld).invert(); ringInverse.copy(model.root.matrixWorld).invert();
      ringStrength.value = model.assembly * model.assembly * .65;
    };
    satellite(model, { a: 2.43, b: 2.3, tilt: [1.26, .16, -.14], phase: .65, speed: .085, radius: .062, index: 0 });
    satellite(model, { a: 2.72, b: 2.37, tilt: [1.10, -.24, .16], phase: 3.5, speed: .055, radius: .040, index: 1, color: '#aebdca' });
    satellite(model, { a: 2.25, b: 2.17, tilt: [1.44, .25, -.08], phase: 5.6, speed: .12, radius: .028, index: 2 });
  }
  function makeMoon() {
    const model = rootFor('moon', [.10, -.24, -.12]);
    core(model, standard({ map: maps.moon, bumpMap: maps.moonBump, bumpScale: .028, color: '#e4e3df', roughness: 1 }), { spin: .009, tilt: -1.05 });
    for (let i = 0; i < 3; i++) satellite(model, { a: 1.33 + i * .21, b: 1.28 + i * .17, tilt: [.88 + i * .33, -.4 + i * .31, i * .47], phase: .7 + i * 2.1, speed: .06 + i * .025, radius: i === 1 ? .022 : .013, index: i });
  }
  function makeOrbits() {
    const model = rootFor('orbits', [1.02, .08, -.06]);
    buildSolarSystem({THREE,ASTRO,mobile,model,maps,sphere,standard,basic,ownGeometry,ownMaterial,part,orbitLine,atmosphere,pointCloud,randomFrom,TAU});
  }
  function makeNebula() {
    const model=rootFor('nebula',[.65,.06,-.24]);
    model.galaxy=buildGalaxy({THREE,ASTRO,mobile,root:model.root,ownGeometry,ownMaterial});
  }
  function makeEarth() {
    const model=rootFor('signals',[.06,-.03,-.12]);
    model.earth=buildEarth({THREE,ASTRO,mobile,root:model.root,maps,ownGeometry,ownMaterial});
  }
  function pixelRatio() {
    const small = state.width <= 760;
    return Math.max(.1, Math.min(window.devicePixelRatio || 1, small ? 1.25 : 1.6, Math.sqrt((small ? 1150000 : 2000000) / (state.width * state.height))) * resolutionScale);
  }
  function resize() {
    if (disposed) return;
    state.width = Math.max(1, window.innerWidth); state.height = Math.max(1, window.innerHeight); state.pixelRatio = pixelRatio();
    if (renderer) {
      renderer.setPixelRatio(state.pixelRatio); renderer.setSize(state.width, state.height, false);
      camera.aspect = state.width / state.height; camera.updateProjectionMatrix();
    } else if (canvas) { canvas.width = Math.max(1, Math.round(state.width * state.pixelRatio)); canvas.height = Math.max(1, Math.round(state.height * state.pixelRatio)); }
    for (const material of pointMaterials) { material.uniforms.uDpr.value = state.pixelRatio; material.uniforms.uAspect.value = state.width / state.height; }
    anchorDirty = true;
    if (ready && !document.hidden) { locate(true); renderFrame(); }
  }
  function bindAnchor() {
    resizeObserver?.disconnect();
    const candidates = Array.from(document.querySelectorAll('[data-celestial-anchor]'));
    const next = candidates.find(node => { const r = node.getBoundingClientRect(); return r.width > 1 && r.height > 1; }) || candidates[0] || null;
    for (const [node, style] of anchorStyles) if (node !== next) { Object.assign(node.style, style); anchorStyles.delete(node); }
    anchor = next;
    if (anchor) {
      if (!anchorStyles.has(anchor)) anchorStyles.set(anchor, { touchAction: anchor.style.touchAction, pointerEvents: anchor.style.pointerEvents, cursor: anchor.style.cursor });
      anchor.style.touchAction = 'pan-y'; anchor.style.pointerEvents = 'auto'; anchor.style.cursor = 'grab';
      resizeObserver?.observe(anchor);
    }
    anchorDirty = true;
  }
  function locate(immediate = false, dt = 0) {
    if (!anchor?.isConnected) bindAnchor();
    if (anchorDirty || job || immediate) {
      const r = anchor?.getBoundingClientRect(), target = state.targetLayout;
      target.visible = Boolean(r && r.width > 2 && r.height > 2 && r.right > 0 && r.left < state.width && r.bottom > 0 && r.top < state.height);
      if (r && r.width > 2 && r.height > 2) { target.cx = r.left + r.width * .5; target.cy = r.top + r.height * .5; target.width = r.width; target.height = r.height; }
      anchorDirty = false;
    }
    const layout = state.layout, target = state.targetLayout;
    layout.visible = target.visible;
    const t = immediate || !job || layout.width <= 1 ? 1 : 1 - Math.exp(-dt * 10);
    for (const key of ['cx', 'cy', 'width', 'height']) layout[key] = lerp(layout[key], target[key], t);
    if (stage) stage.visible = layout.visible;
  }
  function updateJob(dt) {
    if(!job)return;
    job.elapsed=Math.min(job.duration,job.elapsed+dt);state.progress=job.elapsed/job.duration;
    const p=state.progress,incoming=models.get(job.incoming),arrive=smooth(0,1,p);
    incoming.assembly=lerp(job.start,1,arrive);
    const start=job.origin;
    incoming.travel={x:lerp(start.x,0,arrive),y:lerp(start.y,0,arrive),z:0,scale:1};
    for(const from of job.outgoing){const leave=smooth(0,1,p),m=from.model;
      m.assembly=from.assembly*(1-leave);
      m.travel={x:lerp(from.origin.x,-.035,leave),y:lerp(from.origin.y,.008,leave),z:0,scale:1};
    }
    if(p>=1){
      for(const m of models.values()){m.active=m.id===job.incoming;m.assembly=m.active?1:0;m.travel={x:0,y:0,z:0,scale:1};}
      job=null;state.phase='settled';state.progress=1;setData(host,'phase','settled');
    }
  }
  function updateMotion(dt) {
    state.time += dt;
    const pointer = state.pointer, rotation = state.rotation;
    pointer.x = damp(pointer.x, pointer.targetX, 6.32, dt); pointer.y = damp(pointer.y, pointer.targetY, 4.36, dt);
    if (resetting) {
      rotation.targetYaw = damp(rotation.targetYaw, 0, 7, dt); rotation.targetPitch = damp(rotation.targetPitch, 0, 7, dt);
      state.targetZoom = damp(state.targetZoom, 1, 7, dt);
      if (Math.abs(rotation.targetYaw) + Math.abs(rotation.targetPitch) + Math.abs(state.targetZoom - 1) < .001) { rotation.targetYaw = rotation.targetPitch = 0; state.targetZoom = 1; resetting = false; }
    } else if (!pointerDown) {
      rotation.targetYaw = clamp(rotation.targetYaw + dragVelocityX * dt, -1.1, 1.1);
      const pitchLimit=currentScene==='orbits'?.27:.48;
      rotation.targetPitch = clamp(rotation.targetPitch + dragVelocityY * dt, -pitchLimit, pitchLimit);
      dragVelocityX *= Math.exp(-5.2 * dt); dragVelocityY *= Math.exp(-5.2 * dt);
    }
    rotation.yaw = damp(rotation.yaw, rotation.targetYaw, pointerDown ? 17 : 8.5, dt);
    rotation.pitch = damp(rotation.pitch, rotation.targetPitch, pointerDown ? 17 : 8.5, dt);
    state.zoom = damp(state.zoom, state.targetZoom, 7, dt);
    const target = explicitInspect || held ? 1 : 0;
    // Two semi-implicit spring steps remain stable at the .05s frame clamp.
    for (let step = 0; step < 2; step++) {
      const h = dt / 2; inspectVelocity += ((target - state.inspect) * 105 - inspectVelocity * 17.5) * h; state.inspect += inspectVelocity * h;
    }
    state.inspect = clamp(state.inspect, -.035, 1.06);
    updateJob(dt); locate(false, dt);
  }
  function updateModel(model) {
    if(!model.root)return;
    const a=model.assembly,time=state.time,travel=model.travel;
    model.root.visible=model.active&&a>.001;if(!model.root.visible)return;
    const orbiting=model.id==='saturn',drift=orbiting?0:1;
    model.root.position.set(travel.x,travel.y,travel.z);
    const view=model.id===currentScene?{yaw:state.rotation.yaw,pitch:state.rotation.pitch,zoom:state.zoom}:model.view;
    model.root.rotation.set(model.base[0]+view.pitch+state.pointer.y*.025+Math.sin(time*.13)*.012*drift,
      model.base[1]+view.yaw+state.pointer.x*.045+Math.sin(time*.095)*.016*drift,model.base[2]);
    model.root.scale.setScalar(sceneScale(model.id)*travel.scale*view.zoom);
    if(model.sunLight)model.sunLight.intensity=(model.sunIntensity||24)*(stage.scale.x*model.root.scale.x)**2;
    for(const core of model.cores){core.shell.rotation.y=core.tilt+time*core.spin;core.full.visible=true;}
    for(const entry of model.parts){if(entry.motion)entry.motion(time,entry);const n=entry.node;n.position.copy(entry.basePosition);n.rotation.copy(entry.baseRotation);n.scale.copy(entry.baseScale);n.visible=true;}
    for(const entry of model.assemblies){
      if(entry.kind==='points'){entry.node.material.uniforms.uAssembly.value=1;entry.node.material.uniforms.uInspect.value=0;}
      if(entry.kind==='moon'){const angle=time*entry.speed+entry.phase;entry.node.position.set(Math.cos(angle)*entry.radius,Math.sin(angle)*entry.radius*.86,0);}
    }
    model.updateRing?.(time,a,state.pixelRatio,state.layout.width);
    if(model.updateSolar){
      model.updateSolar(time,1,state.pixelRatio,state.layout.width);
      for(const entry of model.solarFades){const material=entry.material;if(material.uniforms?.uOpacity)material.uniforms.uOpacity.value*=a;else material.opacity*=a;material.depthWrite=entry.depthWrite&&a>.995;}
    }
    model.galaxy?.update(time,a,state.pixelRatio,clamp(state.layout.width/950,.95,1.5));
    model.earth?.update(time,a,state.pixelRatio);
    if(model.fadeMaterials)for(const entry of model.fadeMaterials){entry.material.opacity=entry.opacity*a;entry.material.depthWrite=a>.97&&entry.depthWrite;}
  }
  function renderFrame() {
    if (disposed || !ready || document.hidden) return;
    try {
      if (renderer) {
        const viewHeight = 2 * Math.tan(Math.PI / 10) * 12, layout = state.layout;
        stage.position.set((layout.cx / state.width - .5) * viewHeight * state.width / state.height, (.5 - layout.cy / state.height) * viewHeight, 0);
        stage.scale.setScalar(layout.width * viewHeight / state.height);
        camera.position.x = state.pointer.x * .045; camera.position.y = -state.pointer.y * .035; camera.lookAt(0, 0, 0);
        for (let i = 0; i < skyLayers.length; i++) {
          skyLayers[i].position.x = state.pointer.x * (.018 + i * .018); skyLayers[i].position.y = -state.pointer.y * (.015 + i * .014);
        }
        for (const model of models.values()) updateModel(model);
        const solarBlend=models.get('orbits').active ? models.get('orbits').assembly : 0;
        if (world.userData.sunlight) world.userData.sunlight.intensity=3.25*(1-solarBlend*.995);
        if (world.userData.rim) world.userData.rim.intensity=1.22*(1-solarBlend*.985);
        for (const material of pointMaterials) { material.uniforms.uTime.value = state.time; if (material.uniforms.uSky.value < .5) material.uniforms.uSize.value = clamp(layout.width / 470, .68, 1.4); }
        for (const material of orbitMaterials) material.uniforms.uTime.value = state.time;
        world.updateMatrixWorld(true);
        if (models.get('saturn').active) models.get('saturn').updateShadow?.();
        renderer.render(world, camera);
      } else fallback?.draw(state, models, currentScene);
      frameCount++;
    } catch { installFallback(); }
    updateActivity();
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; lastTick = 0; }
  function start() { if (!disposed && ready && !userPaused && !document.hidden && !raf) raf = requestAnimationFrame(tick); }
  function updateActivity() {
    const activity = userPaused ? 'paused' : document.hidden ? 'hidden' : !state.layout.visible ? 'offscreen' : job ? 'transition' : pointerDown?.dragging ? 'dragging' : held || explicitInspect || state.inspect > .035 ? 'inspecting' : 'idle';
    setData(host, 'activity', activity);
  }
  function tick(now) {
    raf = 0;
    if (disposed || userPaused || document.hidden || !ready) { lastTick = 0; return; }
    const rawDt = lastTick ? Math.max(0, (now - lastTick) / 1000) : 0, dt = Math.min(rawDt, .05); lastTick = now;
    updateMotion(dt);
    const before = performance.now(); renderFrame();
    renderAverage = lerp(renderAverage, performance.now() - before, .04);
    if (renderer && rawDt > 0 && state.layout.visible) {
      sampleFrames++; if (rawDt > .029) slowFrames++;
      if (sampleFrames >= 180) {
        if ((slowFrames > 85 || renderAverage > 19) && resolutionScale > .67) { resolutionScale = Math.max(.66, resolutionScale * .86); resize(); }
        sampleFrames = slowFrames = 0;
      }
    }
    start();
  }
  function installFallback() {
    if (disposed || fallback) return;
    stop();
    const old = renderer; renderer = null;
    if (canvas) { canvas.removeEventListener('webglcontextlost', contextLost); canvas.remove(); }
    try { old?.dispose(); } catch { /* A lost context may reject disposal. */ }
    canvas = newCanvas();
    try { fallback = makeCanvasFallback(canvas, images, mobile); } catch { fallback = { draw() {}, dispose() {} }; }
    setData(host, 'renderer', 'canvas'); setData(host, 'loadState', 'ready');
    resize(); if (ready && !document.hidden) renderFrame(); start();
  }
  function contextLost(event) { event.preventDefault(); installFallback(); }
  function hit(clientX, clientY) {
    const l = state.layout;
    if (!l.visible) return false;
    const x = (clientX - l.cx) / Math.max(1, l.width * .49), y = (clientY - l.cy) / Math.max(1, Math.min(l.height * .48, l.width * .42));
    return x * x + y * y < 1;
  }
  function pointerMoved(event) {
    if (disposed || userPaused || document.hidden) return;
    if (event.pointerType !== 'touch') {
      state.pointer.targetX = clamp(event.clientX / state.width * 2 - 1, -1, 1); state.pointer.targetY = clamp(event.clientY / state.height * 2 - 1, -1, 1);
    }
    const p = pointerDown;
    if (!p || p.id !== event.pointerId) return;
    const totalX = event.clientX - p.startX, totalY = event.clientY - p.startY;
    if (p.touch && !p.dragging) {
      if (Math.abs(totalY) > 8 && Math.abs(totalY) > Math.abs(totalX) * 1.05) { releasePointer(); return; }
      if (Math.abs(totalX) < 7 || Math.abs(totalX) < Math.abs(totalY) * 1.1) return;
    }
    if (Math.hypot(totalX, totalY) > 3) p.dragging = true;
    if (event.cancelable && (!p.touch || p.dragging)) event.preventDefault();
    const dx = event.clientX - p.x, dy = event.clientY - p.y, dt = clamp((event.timeStamp - p.stamp) / 1000, .008, .05);
    p.x = event.clientX; p.y = event.clientY; p.stamp = event.timeStamp; resetting = false;
    state.rotation.targetYaw = clamp(state.rotation.targetYaw + dx * .0055, -1.1, 1.1);
    const pitchLimit = currentScene === 'orbits' ? .27 : .48;
    state.rotation.targetPitch = clamp(state.rotation.targetPitch + dy * .004, -pitchLimit, pitchLimit);
    dragVelocityX = clamp(dx * .0015 / dt, -1.3, 1.3); dragVelocityY = clamp(dy * .0011 / dt, -.8, .8);
    if (anchor) anchor.style.cursor = 'grabbing'; updateActivity();
  }
  function pointerPressed(event) {
    if (disposed || userPaused || document.hidden || pointerDown || excluded(event.target) || event.button !== 0 || !anchor?.contains(event.target) || !hit(event.clientX, event.clientY)) return;
    const touch = event.pointerType === 'touch';
    pointerDown = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, stamp: event.timeStamp, touch, dragging: false, capture: touch ? null : anchor };
    if (!touch) {
      if (event.cancelable) event.preventDefault();
      window.getSelection()?.removeAllRanges();
      document.documentElement.classList.add('celestial-dragging');
      try { anchor.setPointerCapture(event.pointerId); } catch { /* Global move/up listeners still release safely. */ }
    }
    dragVelocityX = dragVelocityY = 0; resetting = false; updateActivity();
  }
  function releasePointer(event) {
    if (event && pointerDown && event.pointerId !== pointerDown.id) return;
    const released = pointerDown; pointerDown = null; held = false;
    document.documentElement.classList.remove('celestial-dragging');
    try { if (released?.capture?.hasPointerCapture(released.id)) released.capture.releasePointerCapture(released.id); } catch { /* Detached page anchors need no release. */ }
    if (anchor) anchor.style.cursor = 'grab'; updateActivity();
  }
  function preventDragSelection(event) { if (pointerDown) event.preventDefault(); }
  function pointerLeft() { state.pointer.targetX = state.pointer.targetY = 0; releasePointer(); }
  function wheel(event) {
    if (disposed || userPaused || document.hidden || excluded(event.target) || !anchor?.contains(event.target) || !hit(event.clientX, event.clientY)) return;
    event.preventDefault(); resetting = false;
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? state.height : 1);
    state.targetZoom = clamp(state.targetZoom * Math.exp(-clamp(delta, -180, 180) * .0012), .78, 1.24);
  }
  function layoutChanged() {
    anchorDirty = true;
    if (!disposed && ready && !document.hidden && userPaused) { locate(true); renderFrame(); }
  }
  function visibilityChanged() {
    if (document.hidden) { stop(); releasePointer(); } else { anchorDirty = true; locate(true); renderFrame(); start(); }
    updateActivity();
  }
  async function loadTexture(key, filename) {
    const url = new URL(`./textures/${filename}`, import.meta.url).href;
    return new Promise(resolve => {
      let finished = false, texture;
      const timer = window.setTimeout(() => finish(null), 9000);
      function finish(value) {
        if (finished) { if (value) value.dispose(); return; }
        finished = true; clearTimeout(timer);
        if (value) { value.colorSpace = THREE.SRGBColorSpace; maps[key] = value; images[key] = value.image; }
        resolve(value);
      }
      try {
        texture = new ASTRO.TextureLoader().load(url, value => finish(value), undefined, () => finish(null)); textures.add(texture);
      } catch { finish(null); }
    });
  }

  canvas = newCanvas();
  if (typeof ResizeObserver === 'function') resizeObserver = new ResizeObserver(layoutChanged);
  bindAnchor(); locate(true); resize();
  const loaded = await Promise.all([
    loadTexture('saturn', 'saturn.jpg'), loadTexture('ring', 'saturn_ring_alpha.png'), loadTexture('moon', 'moon.jpg'),
    loadTexture('earth', 'earth_daymap.jpg'), loadTexture('clouds', 'earth_clouds.jpg')
  ]);
  textureReady = loaded.every(Boolean);
  try {
    if (!textureReady) throw new Error('Local astronomy image unavailable');
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    canvas.addEventListener('webglcontextlost', contextLost, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x050814, 0);
    const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const texture of textures) texture.anisotropy = anisotropy;
    maps.moonBump = maps.moon.clone(); maps.moonBump.colorSpace = THREE.LinearSRGBColorSpace; maps.moonBump.needsUpdate = true; textures.add(maps.moonBump);
    world = new THREE.Scene(); camera = new THREE.PerspectiveCamera(36, state.width / state.height, .1, 90); camera.position.z = 12;
    stage = new THREE.Group(); world.add(stage);
    world.add(new ASTRO.AmbientLight('#8295ad', .035)); world.add(new THREE.HemisphereLight('#b4c8df', '#111322', .23));
    const sunlight = new THREE.DirectionalLight('#ffebcc', 3.25); sunlight.position.set(-6.5, 5.5, 7.4); world.add(sunlight); world.userData.sunlight = sunlight;
    const rim = new THREE.DirectionalLight('#7caee6', 1.22); rim.position.set(4, 1.2, -5); world.add(rim); world.userData.rim = rim;
    const night = new THREE.DirectionalLight('#6684a9', .13); night.position.set(3, -2, 5); world.add(night);
    makeSky(); makeSaturn(); makeMoon(); makeOrbits(); makeNebula(); makeEarth();
    for(const id of ['saturn','moon']){const model=models.get(id),seen=new Set();model.fadeMaterials=[];
      model.root.traverse(node=>{for(const material of node.material?(Array.isArray(node.material)?node.material:[node.material]):[]){if(!seen.has(material)&&!material.isShaderMaterial){seen.add(material);model.fadeMaterials.push({material,opacity:material.opacity,depthWrite:material.depthWrite});material.transparent=true;}}});
    }
    const solarModel=models.get('orbits'),solarSeen=new Set();solarModel.solarFades=[];
    solarModel.root.traverse(node=>{for(const material of node.material?(Array.isArray(node.material)?node.material:[node.material]):[])if(!solarSeen.has(material)){solarSeen.add(material);solarModel.solarFades.push({material,depthWrite:material.depthWrite});}});
    // Upload each destination while the canvas is hidden, including both light sets.
    canvas.style.visibility='hidden';
    for(const model of models.values()){model.active=true;model.assembly=1;updateModel(model);}
    if(typeof renderer.compileAsync==='function')await renderer.compileAsync(world,camera);
    for(const model of models.values()){
      for(const other of models.values())other.root.visible=other===model;
      if(typeof renderer.compileAsync==='function')await renderer.compileAsync(world,camera);
      world.updateMatrixWorld(true);model.updateShadow?.();renderer.render(world,camera);
      await new Promise(resolve=>requestAnimationFrame(resolve));
    }
    for(const model of models.values()){model.active=false;model.assembly=0;model.root.visible=false;}
    canvas.style.visibility='';
    resize(); setData(host, 'renderer', 'webgl');
  } catch { installFallback(); }
  const initial=models.get(currentScene);initial.active=true;initial.assembly=0;
  initial.travel={x:.035,y:-.008,z:0,scale:1};
  job={type:'revealing',incoming:currentScene,start:0,origin:{...initial.travel},outgoing:[],duration:.85,elapsed:0};
  ready = true; setData(host, 'loadState', 'ready');
  listen(window, 'resize', resize, { passive: true }); listen(window, 'scroll', layoutChanged, { passive: true });
  listen(window, 'pointermove', pointerMoved, { passive: false }); listen(window, 'pointerdown', pointerPressed, { passive: false });
  listen(window, 'pointerup', releasePointer, { passive: true }); listen(window, 'pointercancel', releasePointer, { passive: true });
  listen(window, 'lostpointercapture', releasePointer, { passive: true });
  listen(document, 'selectstart', preventDragSelection, true); listen(document, 'dragstart', preventDragSelection, true);
  listen(window, 'blur', pointerLeft); listen(window, 'wheel', wheel, { passive: false });
  listen(document.documentElement, 'pointerleave', pointerLeft, { passive: true }); listen(document, 'visibilitychange', visibilityChanged);
  if (document.fonts?.addEventListener) listen(document.fonts, 'loadingdone', layoutChanged);

  const api = {
    setPage(nextPage, _options = {}) {
      if (disposed) return;
      const next = typeof nextPage === 'string' ? nextPage : 'home', id = scenes[next] || (ids.includes(next) ? next : 'moon');
      page = next; bindAnchor();
      // Rebinding the replaced DOM retains a continuous camera transit.
      if(id===currentScene){anchorDirty=true;if(userPaused){locate(true);renderFrame();}return;}
      const previous=models.get(currentScene);
      previous.view={yaw:state.rotation.yaw,pitch:state.rotation.pitch,zoom:state.zoom};
      const outgoing=[];
      for(const model of models.values())if(model.active&&model.id!==id)outgoing.push({model,assembly:model.assembly,origin:{...model.travel}});
      const incoming=models.get(id),startAssembly=incoming.active?incoming.assembly:0;
      const origin=incoming.active?{...incoming.travel}:{x:.035,y:-.008,z:0,scale:1};
      incoming.active=true;incoming.assembly=startAssembly;incoming.travel={...origin};
      currentScene=id;state.phase='travelling';state.progress=0;
      job={type:'travelling',incoming:id,start:startAssembly,origin,outgoing,duration:.82,elapsed:0};
      releasePointer();explicitInspect=false;state.inspect=inspectVelocity=0;resetting=false;
      state.rotation.yaw=state.rotation.targetYaw=incoming.view.yaw;state.rotation.pitch=state.rotation.targetPitch=incoming.view.pitch;
      dragVelocityX=dragVelocityY=0;state.zoom=state.targetZoom=incoming.view.zoom;
      setData(host,'scene',id);setData(host,'phase','travelling');updateActivity();
      if (userPaused) { updateJob(job.duration); locate(true); renderFrame(); } start();
    },
    setPaused(value) {
      if (disposed) return;
      userPaused = Boolean(value);
      if (userPaused) {
        stop(); releasePointer(); state.pointer.targetX = state.pointer.x; state.pointer.targetY = state.pointer.y;
        // The source resets its forming state on pause; reduced motion gets the complete object.
        if (job) { updateJob(job.duration); locate(true); renderFrame(); }
      }
      else { anchorDirty = true; start(); }
      updateActivity();
    },
    setHud() {},
    toggleInspect() { if (disposed) return false; api.setInspect(!explicitInspect); return explicitInspect; },
    setInspect(value) {
      if (disposed) return;
      explicitInspect = currentScene !== 'saturn' && currentScene !== 'orbits' && Boolean(value);
      if (userPaused) { state.inspect = explicitInspect ? 1 : 0; inspectVelocity = 0; renderFrame(); }
      updateActivity(); start();
    },
    resetView() {
      if (disposed) return;
      releasePointer(); explicitInspect = false; resetting = true; dragVelocityX = dragVelocityY = 0;
      state.pointer.targetX = state.pointer.targetY = 0;
      if (userPaused) {
        state.pointer.x = state.pointer.y = 0; state.inspect = inspectVelocity = 0;
        state.rotation.yaw = state.rotation.pitch = state.rotation.targetYaw = state.rotation.targetPitch = 0;
        state.zoom = state.targetZoom = 1; resetting = false; renderFrame();
      }
      updateActivity(); start();
    },
    getState() {
      let meshCount = 0;
      if (world && renderer) world.traverseVisible(node => { if (node.isMesh || node.isPoints) meshCount++; });
      const current=models.get(currentScene),root=current?.root;
      const projectNode=node=>{
        const center=node.getWorldPosition(new THREE.Vector3()),m=node.matrixWorld.elements;
        const radius=Math.hypot(m[0],m[1],m[2]),edge=center.clone().add(new THREE.Vector3(radius,0,0)).project(camera),p=center.clone().project(camera);
        return {x:(p.x+1)*state.width/2,y:(1-p.y)*state.height/2,radius:Math.abs(edge.x-p.x)*state.width/2,depth:-center.clone().applyMatrix4(camera.matrixWorldInverse).z,world: center.toArray()};
      };
      return {
        scene: currentScene, phase: state.phase, progress: Number(state.progress.toFixed(5)),
        press: Number(state.inspect.toFixed(5)), inspect: Number(state.inspect.toFixed(5)), targetInspect: explicitInspect || held,
        rotation: { x: root?.rotation.x ?? state.rotation.pitch, y: root?.rotation.y ?? state.rotation.yaw, z: root?.rotation.z ?? 0, yaw: state.rotation.yaw, pitch: state.rotation.pitch },
        zoom: state.zoom, frameCount, meshCount, textureReady, quality: fallback ? 'canvas' : resolutionScale < 1 ? 'balanced' : qualityBase, pixelRatio: state.pixelRatio,
        paused: userPaused, running: Boolean(raf), time: state.time,
        assemblies: Object.fromEntries([...models].map(([id, model]) => [id, model.assembly])),
        render: renderer ? { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, points: renderer.info.render.points } : null,
        pointerDown:Boolean(pointerDown),selectionLocked:document.documentElement.classList.contains('celestial-dragging'),
        ring: current?.ring ? {particleCount:current.ring.particleCount,largeGrains:current.ring.largeGrains,continuous:true,orbitPhase:state.time*.12,transform:[...current.ring.group.position.toArray(),...current.ring.group.rotation.toArray().slice(0,3),...current.ring.group.scale.toArray()]} : null,
        solar: current?.solar && renderer ? {sun:projectNode(current.solar.sun),planets:current.solar.planets.map(p=>({name:p.name,...projectNode(p.node)})),asteroids:current.solar.asteroidBelt.geometry.attributes.position.count} : null,
        earth:current?.earth&&renderer?{globe:projectNode(current.earth.globe),moon:current.earth.moon?projectNode(current.earth.moon):null,orbit:{...current.earth.moonOrbit,phase:sampleLunarOrbit(state.time).phase}}:null,
        galaxy:current?.galaxy?{stars:current.galaxy.starCount,dust:current.galaxy.dustCount,extent:current.galaxy.extent,...(renderer?{...projectNode(current.root),radius:projectNode(current.root).radius*current.galaxy.extent}:{})}:null,
        layout:{...state.layout},
        transit:{mode:'corner-crossfade',intact:true,worlds:[...models.values()].filter(m=>m.active).map(m=>({id:m.id,opacity:m.assembly,...m.travel,view:m.id===currentScene?{yaw:state.rotation.yaw,pitch:state.rotation.pitch,zoom:state.zoom}:{...m.view}}))}
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true; stop(); releasePointer(); resizeObserver?.disconnect();
      for (const cleanup of cleanups.splice(0)) cleanup();
      canvas?.removeEventListener('webglcontextlost', contextLost);
      try { renderer?.dispose(); } catch { /* Context loss is already handled. */ }
      fallback?.dispose();
      for (const geometry of geometries) { try { geometry.dispose(); } catch {} }
      for (const material of materials) { try { material.dispose(); } catch {} }
      for (const texture of textures) { try { texture.dispose(); } catch {} }
      geometries.clear(); materials.clear(); textures.clear(); geometryCache.clear(); models.clear(); pointMaterials.length = orbitMaterials.length = skyLayers.length = 0;
      for (const key of Object.keys(images)) delete images[key]; for (const key of Object.keys(maps)) delete maps[key];
      for (const [node, style] of anchorStyles) Object.assign(node.style, style); anchorStyles.clear();
      canvas?.remove();
      for (const [node, hidden, display] of hiddenFallbacks) { node.hidden = hidden; node.style.display = display; }
      Object.assign(host.style, originalStyle);
      for (const [key, value] of originalData) { if (value === undefined) delete host.dataset[key]; else host.dataset[key] = value; }
      if (window.__astronomyScene === api) delete window.__astronomyScene;
      renderer = fallback = world = camera = stage = canvas = anchor = job = null;
    }
  };
  if(new URLSearchParams(window.location.search).has('__probe')){
    api.seek=(seconds,{hideMoon=false}={})=>{
      if(!userPaused||!Number.isFinite(Number(seconds)))throw new Error('Pause the diagnostic scene before seeking to a finite time.');
      state.time=Math.max(0,Number(seconds));renderFrame();
      // Query-scoped pixel test: compare the same frozen frame with no Moon draw.
      if(hideMoon&&renderer&&models.get(currentScene)?.earth){models.get(currentScene).earth.moon.visible=false;renderer.render(world,camera);}
      return api.getState();
    };
    window.__astronomyScene=api;
  }
  if (userPaused && job) updateJob(job.duration);
  locate(true); renderFrame(); start(); return api;
}
